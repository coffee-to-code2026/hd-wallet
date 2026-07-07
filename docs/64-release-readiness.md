# Release Readiness

This checklist is the canonical pre-publish gate for HD Wallet Service Kit. It covers package structure, exports, docs/examples, tests, compatibility evidence, and npm release policy.

## Release scope

Publishable workspaces:

| Workspace | Package | Release role |
| --- | --- | --- |
| `packages/shared` | `@hd-wallet/shared` | public types, errors, schemas |
| `packages/wallet-core` | `@hd-wallet/wallet-core` | vault, crypto, HD primitives |
| `packages/wallet-service` | `@hd-wallet/wallet-service` | embeddable service API and storage adapters |
| `packages/wallet-vue` | `@hd-wallet/wallet-vue` | optional Vue plugin/components/composables |
| `packages/wallet-local-client` | `@hd-wallet/wallet-local-client` | local-service HTTP/SSE/WebSocket/IPC client |
| `packages/ethers-adapter` | `@hd-wallet/ethers-adapter` | ethers v6 adapter over local-service provider/RPC |
| `packages/connectors` | `@hd-wallet/connectors` | EIP-1193, viem, EIP-6963, wagmi/RainbowKit, WalletConnect helpers |
| `packages/registry` | `@hd-wallet/registry` | host-owned chain/token registry primitives |
| `apps/local-service` | `@hd-wallet/local-service` | loopback daemon / sidecar CLI |

Private/non-published workspaces:

- `apps/demo`
- `apps/docs`

## Package manifest policy

Every publishable package must have:

- `name`, `version`, `description`, `license`
- `type: "module"`
- `files` including `dist` and `README.md`
- `publishConfig.access: "public"`
- exact internal `@hd-wallet/*` dependency versions matching the root version
- root `exports` for libraries; subpath exports where documented
- `bin` for `@hd-wallet/local-service`

Use the scripted audit instead of checking this manually:

```bash
yarn build
yarn release:audit
```

`release:audit` verifies package manifests, built export targets, README presence, internal dependency versions, and release workflow coverage.

## Public export policy

Current public export surfaces:

| Package | Exports |
| --- | --- |
| `@hd-wallet/shared` | `.` |
| `@hd-wallet/wallet-core` | `.` |
| `@hd-wallet/wallet-service` | `.`, `./file-storage`, `./tauri-storage` |
| `@hd-wallet/wallet-vue` | `.`, `./style.css` |
| `@hd-wallet/wallet-local-client` | `.`, `./ipc` |
| `@hd-wallet/ethers-adapter` | `.` |
| `@hd-wallet/connectors` | `.` |
| `@hd-wallet/registry` | `.` |
| `@hd-wallet/local-service` | `bin: hd-wallet-local-service` |

Rules:

- Keep secrets inside `wallet-core` / `wallet-service`; UI and connectors export public APIs only.
- Do not add deep imports from `src` to examples or docs.
- If a new public subpath is added, update package `exports`, release smoke, README, API docs, and `release:audit` expectations.
- Node-only subpaths such as `@hd-wallet/wallet-service/file-storage` are checked by `release:audit`; browser smoke should not import Node-only modules.

## Release commands

Install:

```bash
yarn install --frozen-lockfile
```

Full local release gate:

```bash
yarn release:check
```

Equivalent expanded gate:

```bash
yarn test
yarn build
yarn workspace @hd-wallet/local-service smoke
yarn release:audit
yarn release:smoke
```

What this covers:

1. unit tests via `yarn test`
2. typecheck, packages, demo, local-service, docs via `yarn build`
3. daemon command smoke via `@hd-wallet/local-service smoke`
4. manifest/export/npm readiness via `release:audit`
5. non-workspace Vite/Vue install/import/build from packed tarballs via `release:smoke`

Pack npm artifacts:

```bash
yarn release:pack
```

Output:

```text
release-artifacts/*.tgz
```

## CI / tag release

- `.github/workflows/ci.yml` runs unit tests, typecheck, build, and `release:audit`.
- `.github/workflows/release.yml` runs `release:check`, then `release:pack`, then uploads all package tarballs.
- Tag trigger: `v*`.

## npm publishing policy

Before real npm publish:

1. Pick the version and update all workspace versions together.
2. Keep internal `@hd-wallet/*` dependencies exact and equal to the released version.
3. Run `yarn install --frozen-lockfile` from a clean checkout.
4. Run `yarn release:check`.
5. Inspect `release-artifacts/*.tgz` with `npm pack --dry-run` or tarball listing if package contents changed.
6. Publish packages in dependency order:
   1. `@hd-wallet/shared`
   2. `@hd-wallet/wallet-core`
   3. `@hd-wallet/wallet-service`
   4. `@hd-wallet/wallet-vue`
   5. `@hd-wallet/wallet-local-client`
   6. `@hd-wallet/ethers-adapter`
   7. `@hd-wallet/connectors`
   8. `@hd-wallet/registry`
   9. `@hd-wallet/local-service`
7. After publish, create a clean external app and install from npm, not workspace tarballs, for final sanity.

## Dependency policy

Current release policy:

- `yarn.lock` is the source of truth for builds and CI.
- Application/dev dependencies can keep semver ranges, but release validation must use `--frozen-lockfile`.
- Internal workspace dependencies must be exact versions.
- For security-sensitive packages (`@noble/*`, `@scure/*`, `viem`, `zod`, `ethers`), update deliberately with changelog review and rerun `yarn release:check`.

Future hardening option:

- Pin runtime crypto/wallet dependencies to exact versions before a public stable release if the team wants fully deterministic npm installs beyond the lockfile.

## Documentation readiness

Required public docs before release:

- Root `README.md`
- `docs/10-quickstart.md`
- `docs/20-host-integration-vue.md`
- `docs/21-ecosystem-connectors.md`
- `docs/23-chain-token-registry.md`
- `docs/30-api-reference.md`
- `docs/40-release-smoke.md`
- `docs/60-local-service-integration.md`
- `docs/61-wallet-local-client-api.md`
- `docs/62-local-service-release.md`
- `docs/63-ethers-adapter.md`
- `docs/65-compatibility-matrix.md`
- package-level `README.md` files
- `examples/README.md`

## Completion criteria for a release candidate

A release candidate is ready when all are true:

- `yarn release:check` passes.
- `docs/65-compatibility-matrix.md` reflects the current evidence and any gaps.
- `_workspace/final/test-report.md` records the final command results.
- No new public API is undocumented.
- No test/demo/temp vault secret is left in tracked release artifacts.
