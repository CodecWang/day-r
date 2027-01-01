# System overview

Dayℝ runs three Node.js processes from a [pnpm and Nx TypeScript workspace](../../package.json).
The browser talks to the web app. Only the API and worker connect to the
data services and mount photo storage. Follow a single import through these
boundaries in the [photo lifecycle](photo-lifecycle.md).

```mermaid
flowchart LR
    Browser -->|HTTP| Web["Next.js web"]
    Web -->|"/api/v1/*"| API["Fastify API"]
    API <--> DB[("PostgreSQL + pgvector")]
    Worker["Background worker"] <--> DB
    API <--> Redis[("Redis: BullMQ and Pub/Sub")]
    Redis <--> Worker
    API --- Originals["Photo roots"]
    Worker --- Originals
    API --- Data["Application data"]
    Worker --- Data
```

## Process boundaries

- **Web** renders the React UI and [proxies same-origin API requests](../../apps/web/src/app/api/v1/%5B...path%5D/route.ts),
  including streaming responses. In [Compose](../../compose.yaml) only web
  publishes a host port (default `127.0.0.1:1224`); it reaches the API at
  `http://api:1225`. See [web architecture](web.md) for client state and routing.
- **[API](../../apps/api/src/main.ts)** handles [Better Auth sessions](../../apps/api/src/app/auth.ts).
  [Fastify hooks](../../apps/api/src/app/app.ts) resolve membership and enforce
  permissions for protected routes. The API serves queries and files and
  queues long-running work. Web and API share [Zod wire schemas](../../libs/dto/src/index.ts).
- **[Worker](../../apps/worker/src/main.ts)** consumes jobs, schedules maintenance
  and processes deletions. It runs media decoding, Sharp preview generation
  and optional local ONNX inference. It has no public HTTP endpoint.

## State and ownership

**PostgreSQL** holds the [Prisma data model](../../libs/db/prisma/schema.prisma):
accounts, libraries, source configuration, photo metadata, file references,
task progress and indexes, including pgvector embeddings. The [database scope](../../libs/db/src/lib/scope.ts)
distinguishes a signed-in member from a worker operating on a library ID.
[Visibility predicates](../../libs/db/src/lib/visibility.ts) restrict normal gallery
reads to non-trashed photos with an eligible file in an enabled source.

**Redis** carries [BullMQ jobs](../../libs/queue/src/lib/queue.ts) and transient
Pub/Sub messages for [task notifications](../../libs/queue/src/lib/task-events.ts)
and [text encoding](../../libs/queue/src/lib/semantic.ts). Use database records,
not notification delivery or queue retention, to determine task outcomes.

**The filesystem** separates originals from installation-wide working data.
API and worker need identical [runtime paths](../../libs/queue/src/lib/storage.ts):

- `STORAGE_DIRS` allows roots (`/photos` in Compose, read-only by default).
  A library selects content sources within those roots. Scanning works on
  read-only media; uploads require a writable destination.
- `APP_DATA_ROOT` (`/data` in Compose) holds staged uploads, preview files,
  model files and authentication material. It is not a photo destination.

See [storage contracts](../storage.md) for mount and source invariants,
[development](../development.md) for local commands and the
[decision records](decisions/README.md) for design rationale.
