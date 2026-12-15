import { createClient } from 'redis';

const channel = 'day-r:tasks:changed';

function connection(url: string, onError: (error: Error) => void) {
  const client = createClient({ url, disableOfflineQueue: true });
  client.on('error', onError);
  return client;
}

export function createTaskPublisher(redisUrl: string, onError: (error: Error) => void) {
  const client = connection(redisUrl, onError);
  return {
    async ready() {
      await client.connect();
    },
    async publish() {
      if (client.isReady) await client.publish(channel, '1').catch(onError);
    },
    async close() {
      if (client.isOpen) client.destroy();
    },
  };
}

export function createTaskSubscriber(redisUrl: string, onError: (error: Error) => void) {
  const client = connection(redisUrl, onError);
  const listeners = new Set<(connected: boolean) => void>();
  let subscribed = false;
  const notify = () => {
    for (const listener of listeners) listener(subscribed && client.isReady);
  };
  client.on('ready', notify);
  client.on('reconnecting', notify);
  return {
    async ready() {
      await client.connect();
      await client.subscribe(channel, notify);
      subscribed = true;
      notify();
    },
    listen(listener: (connected: boolean) => void) {
      listeners.add(listener);
      listener(subscribed && client.isReady);
      return () => listeners.delete(listener);
    },
    async close() {
      listeners.clear();
      if (client.isOpen) client.destroy();
    },
  };
}
