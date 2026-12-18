# DayR Docker image size — 2026-12-18

DayR still ships one image for Web, API, worker and schema initialization.
The [Compose file](../../../compose.yaml), service commands, database schema
and storage paths do not need to change. No models or user data are bundled.

## Results

Cold downloads fell by **73.6% on ARM64** and **72.2% on AMD64**. All values
below are decimal MB (1 MB = 1,000,000 bytes), measured separately per platform.

| Platform | Compressed layers before → after | Saved per cold pull | Uncompressed layers before → after |
| --- | ---: | ---: | ---: |
| Linux ARM64 | 497.05 → 131.07 | 365.98 MB | 1,488.55 → 432.39 |
| Linux AMD64 | 498.99 → 138.75 | 360.24 MB | 1,474.92 → 432.54 |

These are local Buildx measurements, not estimates or a published release.
The baseline was `406832e`; `dfbbf98` changed release automation, Compose
and docs but not the image inputs. Both builds used the same lockfile, Node
26.15.1 `node:26-trixie-slim` base (index `sha256:733cc443cf6497f7bbaa3e522c0367f36a806b53713eae68cbc28bfbc5e8849b`),
pnpm 12.25.1 and Buildx 0.33.0 on an ARM64 host. AMD64 ran under emulation.

Docker Desktop's **Disk usage** is a different metric: it can include compressed
content, unpacked files and filesystem overhead. On this machine the ARM64
entry for published `v0.1.3` showed **2.1 GB**, versus **600 MB** for the new
local ARM64 entry. The AMD64 entry showed 608 MB after unpacking. Do not add
the two platforms together for a normal single-platform pull, or multiply the
image by the number of services. Shared layers, cached downloads, build cache
and persistent application data affect actual free space.

### Where the bytes went

ARM64 compressed layer sizes, grouped by their [Dockerfile](../../../Dockerfile) steps:

| Layer group | Before | After |
| --- | ---: | ---: |
| Node, Debian and certificates | 91.49 MB | 91.49 MB |
| Production workspace → backend runtime dependencies | 325.52 MB | 34.28 MB |
| Full `.next` → standalone server and static assets | 79.40 MB | 4.66 MB |
| Other app code, schema and entrypoints | ~0.64 MB | ~0.64 MB |

## What changed

- **Web:** Only the Docker build sets `DAYR_STANDALONE=1`. Next traces
  dependencies from the monorepo root. Copy its standalone server, static
  assets and public files, not the full Next package, compiler or Turbopack
  cache. The [entrypoint](../../../apps/web/scripts/standalone.mjs) validates
  the existing API and port settings, maps `WEB_PORT` to `PORT` and binds
  to `0.0.0.0` in the container. Regular `next dev` and `next start` still
  use the original configuration.
- **API and worker:** A filtered production install alone still resolved
  optional peers including Next and the Prisma CLI. The [runtime copier](../../../tools/docker/runtime.mjs)
  starts from the API and worker, follows pnpm's isolated dependency links
  and copies reachable store entries with their relative links intact. It
  skips the optional `next` and `prisma` peer links, third-party source maps
  and TypeScript declarations. The final image never gets those discarded
  files in a lower layer.
- **Prisma:** Generate the client on the build host. Keep the generated
  client, MariaDB adapter and MySQL query compilers; omit Studio, CLI tools
  and other databases' query compilers. The SQL initialization snapshot is
  still available at `/app/schema.sql`.
- **Native libraries:** Run dependency selection in the target stage, so
  Node's `process.arch` selects `linux/x64` or `linux/arm64` for ONNX.
  Exclude the build host's traced Sharp and `@img` packages; Web and the
  worker resolve the same target-native Sharp installation. Keep Debian
  glibc and ONNX CPU support.

## Reproducing the comparison

Build each revision from the repository root with the same builder and
base digest. Use a different output path per run:

```sh
docker buildx build --platform linux/arm64,linux/amd64 \
  --output type=oci,dest=/tmp/dayr-image.tar .
```

For each Linux manifest in the OCI index, sum `layers[].size` for the
compressed result and sum the lengths of the gzip-decoded layer tar streams
for the uncompressed result. Do not count attestations, config JSON, index
metadata or the outer archive. These are layer totals, not `du` of a merged
filesystem. A warm pull can download much less.

For published images, the [release workflow](../../../.github/workflows/regression.yml)
reports compressed layer bytes for each Linux platform in the Actions summary.
It warns above 250 MB per platform. The threshold is advisory, not a release
gate.

## Validation and upgrade checklist

- Both images had no broken symlinks. Sharp resolved from Next and the
  worker, encoded AVIF, and ONNX Runtime executed an in-memory Identity model
  on CPU on both architectures. This checks the binding, not recognition
  accuracy or external model downloads.
- A fresh ARM64 Compose stack initialized MySQL, served the home page and
  20 referenced static assets, created the first administrator, registered
  a read-only photo source and scanned a JPEG through Redis and the worker.
  The authenticated Web proxy returned an AVIF thumbnail. AMD64 Web also
  served the page and proxied a session request on a non-default `WEB_PORT`.
- Repeat these checks after dependency changes. In particular, verify the
  pnpm virtual store layout, ONNX `bin/napi-v6` path, generated Prisma imports
  and the shared Sharp version. If adding a backend that needs a previously
  excluded peer or another database, update the runtime selection first.
