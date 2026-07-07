# Quickstart

This kit is an embeddable EVM wallet service. Host apps choose one or more integration layers:

```text
wallet-service        headless auth/account/signing APIs
wallet-vue            optional Vue UI and approval modal
connectors            EIP-1193 / EIP-6963 / viem / wagmi / RainbowKit / WalletConnect bridge
registry              host-owned chain/token metadata helpers
local-service         loopback daemon mode
```

## 1. Install

```bash
yarn add @hd-wallet/wallet-service @hd-wallet/wallet-vue @hd-wallet/connectors @hd-wallet/registry viem vue
```

## 2. Create the service

```ts
import {
  IndexedDbStorageAdapter,
  createLocalApprovalController,
  createWalletService
} from '@hd-wallet/wallet-service';

export const approval = createLocalApprovalController();

export const service = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'host-wallet-vault' }),
  autoLockMinutes: 15,
  approvalRequester: approval,
  approvalTimeoutMs: 60_000
});

// Later, from a security/settings screen:
await service.auth.changePassword({
  currentPassword: 'password-123',
  newPassword: 'new-password-123'
});
```

## 3. Mount Vue UI

```ts
import { createApp } from 'vue';
import { createHdWalletPlugin } from '@hd-wallet/wallet-vue';
import '@hd-wallet/wallet-vue/style.css';
import App from './App.vue';
import { service } from './wallet';

createApp(App)
  .use(createHdWalletPlugin({ service }))
  .mount('#app');
```

```vue
<script setup lang="ts">
import { HdWalletPanel, WalletApprovalModal } from '@hd-wallet/wallet-vue';
import { approval } from './wallet';
</script>

<template>
  <HdWalletPanel />
  <WalletApprovalModal :controller="approval" />
</template>
```

## 4. Expose an EIP-1193 provider

```ts
import { announceEip6963Provider, createHdWalletProvider } from '@hd-wallet/connectors';
import { service } from './wallet';

export const provider = createHdWalletProvider({
  provider: service.provider,
  context: () => ({ origin: location.origin, name: document.title })
});

announceEip6963Provider({ provider });
```

Use the same provider as a viem custom transport:

```ts
import { createWalletClient } from 'viem';
import { mainnet } from 'viem/chains';
import { createHdWalletViemTransport } from '@hd-wallet/connectors';
import { provider } from './provider';

export const walletClient = createWalletClient({
  chain: mainnet,
  transport: createHdWalletViemTransport(provider)
});
```

## 5. Use host-owned chain/token registry

```ts
import { BUILTIN_EVM_CHAINS, mergeRegistryChains } from '@hd-wallet/registry';

const chains = mergeRegistryChains({
  builtins: BUILTIN_EVM_CHAINS,
  custom: JSON.parse(localStorage.getItem('custom-chains') ?? '[]')
});
```

Chain and token metadata stays in host storage. The encrypted vault still stores only wallet secrets and account profile data.

## 6. Optional risk, simulation, and policy

```ts
import { createLocalPolicyEngine, createWalletService } from '@hd-wallet/wallet-service';

const service = createWalletService({
  policyEngine: createLocalPolicyEngine({
    rules: [
      {
        id: 'warn-high-risk',
        effect: 'warn',
        riskLevels: ['high', 'unknown'],
        description: 'High-risk transaction. Review before approving.'
      }
    ]
  }),
  transactionSimulator: async ({ transaction }) => ({
    status: 'unknown',
    summary: 'Host simulation service was not configured for this transaction.',
    raw: transaction
  })
});
```

When these adapters are not configured, existing signing, transfer, approval, and activity behavior remains unchanged.

## 7. Try the demo

```bash
yarn install
yarn dev
```

Open the printed Vite URL. The demo starts with Ethereum and BSC Testnet, supports custom EVM chain CRUD, ERC20 token CRUD, embedded mode, and local-service mode.
