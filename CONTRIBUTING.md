# Contributing to Dayℝ

Follow the [developer setup](README.md#developer-setup) with a dedicated database,
queue and test photos. For a user guide change alone, [run the docs site](docs/development.md#user-guide)
without starting the photo server.

## Licensing contributions

By submitting original code for inclusion in Dayℝ, you agree to license it
under the [GNU AGPL version 3 only](LICENSE) (`AGPL-3.0-only`). You retain
your copyright. Submit only work you have the right to license.

For third-party material, identify the source, version and license in the PR.
Preserve required copyright and license notices, check compatibility with the
intended distribution and update [third-party notices](THIRD_PARTY_NOTICES.md).

## Scope the change

1. Start from the [developer index](docs/README.md). Find the relevant product
   specification and describe the expected behavior before changing it.
2. Work on a branch from `main`. Keep the fix and its tests together; avoid
   mixing unrelated refactors or formatting changes into the same PR.
3. Follow the [workspace boundaries](docs/development.md#workspace-map).
   For API changes, update the [shared contracts](libs/dto/README.md) and
   consumers together. For database changes, [keep both schemas aligned](libs/db/README.md#keeping-the-two-schemas-aligned)
   and document how existing installations upgrade.
4. For UI changes, read the [web instructions](apps/web/AGENTS.md) first.
   Check both languages. Update the [product specs](docs/product-specs/README.md)
   for behavior changes and both user guide translations for changed workflows.

## Verify the behavior

For a bug, add a focused regression test that fails before the fix. Run the
smallest relevant checks from the repository root, then cover affected consumers.

| Change | Start with | When it crosses a boundary |
| --- | --- | --- |
| Web interaction | `pnpm nx test web` | [Browser tests](apps/web/README.md#validation) for a complete user journey |
| API or request schema | `pnpm nx run-many -t test -p api dto` | Check the [web client](apps/web/README.md#api-connection) and other consumers |
| Import or background job | `pnpm nx test worker` | [Ingestion E2E](apps/api-e2e/README.md#ingestion-e2e) with disposable services, not just the HTTP health check |
| Database | `pnpm nx test db` | [Schema drift check](libs/db/README.md#keeping-the-two-schemas-aligned) or [photo attribute integration test](libs/db/README.md#integration-verification) against a disposable database |
| User guide | `pnpm nx build docs` | `pnpm nx preview docs` to check navigation, search and both locales |

For code changes, run the project's lint and type checks where available
(`pnpm nx show project api` lists targets; `pnpm nx run-many -t lint typecheck -p api`
checks the API). For setup failures, see [troubleshooting](docs/troubleshooting.md).

## Submit a pull request

- Review the staged diff after the [local hooks](docs/development.md#local-commit-checks)
  run. Use a descriptive commit title such as `fix(web): preserve selection after sorting`.
- Target `main`. Describe the problem, what changed, how to reproduce it and
  which checks passed or were skipped. Include before/after screenshots for
  visual changes using non-private sample data.
- Call out new dependencies, migration steps and any impact on stored photos.
  Keep credentials, private paths and personal photos out of logs and fixtures.
- Check both [CI](docs/development.md#tests-and-continuous-integration) and the
  [quality gate](docs/architecture/quality-gate.md). A passing unit test does
  not cover production bundle budgets or browser behavior contracts.
