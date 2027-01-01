# Dayℝ developer documentation

Start with [developer setup](../README.md#developer-setup) or [开发者上手](../README.cn.md#development).
For installation, everyday use and server administration, see the [user guide](https://dayr.codec.wang/en/) or [使用指南](https://dayr.codec.wang/).

## First time here?

1. Read the [system overview](architecture/overview.md) to see which services run and where data lives.
2. [Follow a photo from import to search](architecture/photo-lifecycle.md) to see how the services work together.
3. Use the [contribution guide](../CONTRIBUTING.md) to choose tests and prepare a pull request.

## Run and test locally

- [Development commands](development.md#development-commands) · [HTTPS and LAN access](dev-https.md) · [Troubleshooting](troubleshooting.md)
- [Workspace map](development.md#workspace-map) · [Tests and CI](development.md#tests-and-continuous-integration) · [Pull request quality gate](architecture/quality-gate.md)

## Work on a feature

Start with the [product specifications](product-specs/README.md) for expected behavior, then follow the change through the relevant components:

| Area | Where to look |
| --- | --- |
| Browser and UI state | [Web app](../apps/web/README.md) · [Web architecture](architecture/web.md) · [UI instructions](../apps/web/AGENTS.md) |
| Requests and permissions | [API](../apps/api/README.md) · [Shared contracts](../libs/dto/README.md) · [API end-to-end tests](../apps/api-e2e/README.md) |
| Background processing | [Queue](../libs/queue/README.md) · [Worker](../apps/worker/README.md) · [Worker tools](../apps/worker/tools/README.md) |
| Persistent data | [Database and migrations](../libs/db/README.md) · [Storage and content sources](storage.md) |

## Design and architecture

- **UI:** [Principles](design/design-principles.md) · [Tokens](design/design-tokens.md) · [Components](design/component-guidelines.md) · [Responsive design](design/responsive-design.md) · [UI writing](design/ui-writing.md)
- **Technical choices:** [Architecture decision records](architecture/decisions/README.md) explain why a choice was made. [Benchmark reports](architecture/benchmarks/) describe measurements under specific conditions, not current performance guarantees.

## Document and release changes

- [Edit and preview the bilingual user guide](development.md#user-guide). Keep user instructions there, feature behavior in the product specifications and implementation details in the relevant project README.
- [Build a local image](development.md#build-a-local-image) · [Publish a version](development.md#publish-a-version)
