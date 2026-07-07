# Local Service Release Checklist

This repo intentionally does not add e2e tests unless requested. Release validation is command-based.

## Required checks

For a full release candidate, use the root release gate:

```bash
yarn install --frozen-lockfile
yarn release:check
```

Expanded equivalent:

```bash
yarn test
yarn build
yarn workspace @hd-wallet/local-service smoke
yarn release:audit
yarn release:smoke
```

## Package outputs

Packages/apps involved in the release:

```text
packages/shared
packages/wallet-core
packages/wallet-service
packages/wallet-vue
packages/wallet-local-client
packages/ethers-adapter
packages/connectors
packages/registry
apps/local-service
apps/demo
apps/docs
```

Publishable npm artifacts:

```text
@hd-wallet/shared
@hd-wallet/wallet-core
@hd-wallet/wallet-service
@hd-wallet/wallet-vue
@hd-wallet/wallet-local-client
@hd-wallet/ethers-adapter
@hd-wallet/connectors
@hd-wallet/registry
@hd-wallet/local-service
```

`apps/local-service` exposes:

```json
{
  "bin": {
    "hd-wallet-local-service": "./dist/index.js"
  }
}
```

## Local package smoke

```bash
yarn workspace @hd-wallet/local-service build
yarn workspace @hd-wallet/local-service smoke
node apps/local-service/dist/index.js --help
node apps/local-service/dist/index.js --port 37987 --vault-dir /tmp/hd-wallet-service
```

## Tag release workflow

The repository CI validates tests/typecheck/build and release manifest audit. For release tags, use `.github/workflows/release.yml`:

1. `yarn install --frozen-lockfile`
2. `yarn release:check`
3. `yarn release:pack`
4. upload `release-artifacts/*.tgz`

## Release artifacts

The release workflow packs npm-style tarballs for all public libraries and the local-service CLI. Native installers/sidecars can consume `@hd-wallet/local-service` as the sidecar payload and invoke `hd-wallet-local-service` with loopback-only arguments.

## Related docs

- `docs/64-release-readiness.md`
- `docs/65-compatibility-matrix.md`
- `docs/40-release-smoke.md`
