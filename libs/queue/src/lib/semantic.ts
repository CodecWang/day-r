import { randomUUID } from 'node:crypto';

import { createClient } from 'redis';
import { z } from 'zod';

import { photoSearchTermSchema } from '@day-r/dto';

// Queries are ephemeral: don't put search terms in persisted BullMQ jobs.
const channel = 'day-r:semantic:v1';
const requestSchema = z.object({ id: z.uuid(), q: photoSearchTermSchema });
const resultSchema = z.object({
  id: z.uuid(),
  vector: z.array(z.number()).length(1024).nullable(),
});

function pair(url: string, onError: (error: Error) => void) {
  const pub = createClient({ url, disableOfflineQueue: true });
  const sub = pub.duplicate();
  pub.on('error', onError);
  sub.on('error', onError);
  return {
    pub,
    sub,
    async connect() {
      await Promise.all([pub.connect(), sub.connect()]);
    },
    close() {
      if (sub.isOpen) sub.destroy();
      if (pub.isOpen) pub.destroy();
    },
  };
}

export function createSemanticClient(url: string, onError: (error: Error) => void) {
  const redis = pair(url, onError);
  const pending = new Map<string, (vector: number[] | null) => void>();
  return {
    async ready() {
      await redis.connect();
      await redis.sub.subscribe(`${channel}:result`, (raw) => {
        try {
          const { id, vector } = resultSchema.parse(JSON.parse(raw));
          pending.get(id)?.(vector);
        } catch (error) {
          onError(new Error('Invalid semantic response', { cause: error }));
        }
      });
    },
    async encode(q: string) {
      if (pending.size >= 16) throw new Error('Encoder busy');
      const id = randomUUID();
      const result = new Promise<number[] | null>((resolve) => pending.set(id, resolve));
      const timeout = setTimeout(() => pending.get(id)?.(null), 15000);
      try {
        const sent = redis.pub.publish(channel, JSON.stringify({ id, q }));
        const vector = await Promise.race([result, sent.then((count) => (count ? result : null))]);
        if (!vector) throw new Error('No response from text encoder');
        return Float32Array.from(vector);
      } finally {
        clearTimeout(timeout);
        pending.delete(id);
      }
    },
    close() {
      for (const resolve of pending.values()) resolve(null);
      redis.close();
    },
  };
}

export function createSemanticResponder(
  url: string,
  encode: (q: string) => Promise<Float32Array>,
  onError: (error: Error) => void,
) {
  const redis = pair(url, onError);
  let pending = Promise.resolve();
  return {
    async ready() {
      await redis.connect();
      await redis.sub.subscribe(channel, (raw) => {
        pending = pending
          .then(async () => {
            const { id, q } = requestSchema.parse(JSON.parse(raw));
            let vector: number[] | null = null;
            try {
              vector = Array.from(await encode(q));
            } catch (error) {
              onError(new Error('Text encoding failed', { cause: error }));
            }
            await redis.pub.publish(`${channel}:result`, JSON.stringify({ id, vector }));
          })
          .catch((error: unknown) =>
            onError(new Error('Semantic request failed', { cause: error })),
          );
      });
    },
    async close() {
      await pending;
      redis.close();
    },
  };
}
