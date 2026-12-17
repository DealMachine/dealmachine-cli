# DealMachine CLI

This repository owns the public `@dealmachine/cli` package, the `dealmachine` npm alias, and the existing agent plugin assets. Start with [development](docs/development.md), [releases](docs/releases.md), and the [Command reference](docs/commands.md).

Use `codex/` task branches and PRs into `staging`. Merging into `master` publishes to customers, so `master` only takes a release from `staging` or an urgent hotfix. Inspect Git status before editing and preserve unrelated work. Node.js 22.18 or newer is recommended for development; the shipped CLI supports Node.js 18 and newer.

Public Commands live in `src/commands`; HTTP, configuration and output helpers live in `src/lib`. Keep ESM `.js` import extensions in TypeScript. The repository builds independently with `npm ci` and `npm run check`. No Next checkout, database or API credentials are needed for those checks.

Do not copy private beta Commands, private references, application credentials or backend source from Next into this public repository. Next's private CLI extends the installed npm artifact. Keep the public artifact guard and packed-install check passing. The bundled CLI Playbook lives at `playbook/PLAYBOOK.md`; the existing MCP-oriented agent plugin lives under `skills/dealmachine`. They have different execution surfaces. The Playbook's search steps and recipes section (between its `search-protocol` markers) is the one home of that text: the MCP's `assets/playbook.md` and Next's `packages/playbooks/playbook/SKILL.md` and `packages/cli-private/playbook.md` carry exact copies, each held by a hash test. Change it here first, update `playbook/shared-sections.json`, then copy it into those three (APP-28438).

Use the existing behavioral tests for changed Commands. Run `npm run check` and `npm run test:package` for packaging or release changes. Cold-start published/deployed evaluations contact external services and are separate release verification.

Set versions with `npm run release:version -- <version>` so the canonical package, alias and lockfile agree. A test version such as `0.5.1-feature.1` never merges: the required checks refuse it on a pull request into `staging` or `master`, so set a stable version before queuing. A release requires an explicit channel and approved release scope. Publishing the CLI does not deploy the API, MCP server, docs site or Next app.

Every merge into `master` publishes both packages to npm `latest` within minutes; the GitHub `PRODUCTION_DEPLOY_ENABLED` variable has been `true` since October 22, 2026. A staging merge publishes nothing. Release `staging` into `master` only once the API changes the new commands call are live in production. The committed stable version is a release floor; the workflow selects the next available patch and records the source SHA in both packages. Source delivery alone never authorizes changing the gate or npm publisher settings. See the release guide for retry, integrity and setup requirements.

Call CLI capabilities Commands, API capabilities Endpoints, and distributable agent instructions Playbooks. Write concrete copy and do not add em dashes to docs or comments.

For new or changed Commands, assess the candidate package smoke and read-only live smoke described in docs/development.md. Update useful coverage in the same PR and identify uncovered behavior explicitly. Keep the corresponding Factory regression case and runner source version coordinated; unit tests alone do not prove the deployed service contract.

## Test design

Follow [Factory's testing policy](https://github.com/DealMachine/dealmachine-factory/blob/master/guides/testing.md). Start with end-to-end behavior and reuse its existing test owner. For this repository, prefer executable request, route, protocol or integration tests that exercise real owned code. Visible app journeys use Factory's E2E workflow before implementation when possible. Add a unit test only when it is fast, deterministic and protects a distinct useful contract, such as API validation, money, permissions, parsing or serialization.

Avoid duplicate scenarios, mock-only behavior, private call counts and source checks that merely freeze an implementation. Keep independent public, security, storage and release contracts. A fix needs one regression that fails without the repair. During separately authorized cleanup, record the removed test's actual proof and its surviving owner, run the baseline, and obtain an independent preservation review. Ordinary feature work preserves existing coverage; this policy grants no unattended deletion authority.
