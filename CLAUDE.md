# CLAUDE.md

Guidance for contributors and coding agents working in this repository.

## What this is

`@appolabs/appo` is the Appo CLI: it turns a website into native iOS and Android apps and publishes them on the App Store and Google Play, from a terminal or an AI agent.

## Requirements

- Node.js 18 or later (CI runs Node 22).
- No runtime dependencies; development tools are listed under `devDependencies`.

## Commands

```bash
npm ci                    # install
npm run lint              # eslint over bin/, src/, test/
npm run typecheck         # tsc --noEmit
npm test                  # unit and integration tests (vitest)
npm run test:integration  # integration tests only
```

Run lint, typecheck and tests before committing.

## Layout

- `bin/` entry point of the `appo` executable.
- `src/` command implementation and the importable modules `ops`, `api` and `config`, with `.d.mts` type stubs.
- `test/` unit tests, integration tests, fixtures and helpers.

## Conventions

- ES modules with the `.mjs` extension.
- The exported modules never print or exit; errors are thrown with the API envelope attached.
- New behavior comes with a test in `test/unit/` or `test/integration/`.
- Commit messages use the conventional form (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).

## Release

Every push to `master` runs `.github/workflows/release.yml`, which lints, type-checks, tests and publishes to npm with provenance. When the current version already has a tag, the workflow bumps the patch version first. To choose a specific version, make a manual `chore(release): X.Y.Z` commit that sets it in `package.json`.
