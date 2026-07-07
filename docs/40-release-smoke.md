# Release Smoke Test

Use this before publishing package artifacts. The goal is to verify that a non-workspace Vite + Vue host can install packed packages, import the public browser-safe API, type-check, and build.

The scripted command is preferred:

```bash
yarn release:smoke
```

It will:

1. pack publishable packages into `_workspace/release-smoke/tarballs`
2. install those tarballs into `_workspace/release-smoke/app`
3. run `yarn typecheck`
4. run `yarn build`

## 1. Build packages first

```bash
yarn build
```

## 2. Pack package tarballs

Use the scripted pack command instead of hand-writing paths:

```bash
yarn release:pack
```

For the release smoke app specifically:

```bash
node scripts/release-pack.mjs _workspace/release-smoke/tarballs
```

Publishable artifacts:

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

## 3. Install from a temporary host app

The smoke host depends on browser-safe local tarballs explicitly:

```json
{
  "dependencies": {
    "@hd-wallet/shared": "file:../tarballs/hd-wallet-shared-0.1.0.tgz",
    "@hd-wallet/wallet-core": "file:../tarballs/hd-wallet-wallet-core-0.1.0.tgz",
    "@hd-wallet/wallet-service": "file:../tarballs/hd-wallet-wallet-service-0.1.0.tgz",
    "@hd-wallet/wallet-vue": "file:../tarballs/hd-wallet-wallet-vue-0.1.0.tgz",
    "@hd-wallet/wallet-local-client": "file:../tarballs/hd-wallet-wallet-local-client-0.1.0.tgz",
    "@hd-wallet/ethers-adapter": "file:../tarballs/hd-wallet-ethers-adapter-0.1.0.tgz",
    "@hd-wallet/connectors": "file:../tarballs/hd-wallet-connectors-0.1.0.tgz",
    "@hd-wallet/registry": "file:../tarballs/hd-wallet-registry-0.1.0.tgz",
    "ethers": "^6.17.0",
    "viem": "^2.41.0",
    "vue": "^3.5.24"
  }
}
```

The app also uses Yarn v1 `resolutions` for all local `@hd-wallet/*` tarballs because internal package dependencies point to exact version `0.1.0`; without resolutions, Yarn may try to resolve them from npm instead of the local tarballs.

## 4. Minimum import smoke

The host imports:

```ts
import { createWalletService, MemoryStorageAdapter } from '@hd-wallet/wallet-service';
import { HdWalletPanel, WalletApprovalModal, createHdWalletPlugin } from '@hd-wallet/wallet-vue';
import '@hd-wallet/wallet-vue/style.css';
import { createHdWalletProvider, createHdWalletViemTransport } from '@hd-wallet/connectors';
import { BUILTIN_EVM_CHAINS, mergeRegistryTokens } from '@hd-wallet/registry';
import { createWalletLocalClient } from '@hd-wallet/wallet-local-client';
import { createHdWalletEthersProvider } from '@hd-wallet/ethers-adapter';
```

This covers:

- package root exports
- CSS subpath export
- headless composables
- Vue plugin/components
- viem chain adapter helper
- connectors: EIP-1193, viem transport, EIP-6963, wagmi/RainbowKit shapes
- registry chain/token helpers
- local-service client API and IPC helper
- ethers adapter import surface
- service creation with storage, approval, and chain client injection

Node-only package paths, such as `@hd-wallet/wallet-service/file-storage`, are checked by `yarn release:audit` instead of the browser smoke app.

## 5. Validate

Inside the temporary host app:

```bash
yarn install
yarn typecheck
yarn build
```

Passing criteria:

- install resolves all local tarballs
- `vue-tsc` passes
- Vite build passes
- no workspace alias is used by the smoke host
- browser-safe public APIs remain importable from packed packages
