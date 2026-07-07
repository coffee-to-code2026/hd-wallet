# Host Integration Example (Vue 3 + Vite)

This project is designed as an embeddable wallet service, not a standalone wallet app.

## 1. Install

```bash
yarn add @hd-wallet/wallet-service @hd-wallet/wallet-vue viem vue
```

## 2. Create one wallet service instance

```ts
// src/wallet.ts
import { IndexedDbStorageAdapter, createWalletService } from '@hd-wallet/wallet-service';

export const walletService = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'host-wallet-vault' }),
  autoLockMinutes: 15
});
```

Keep the service as a singleton in the host app. The host should talk to wallet capability through this service boundary instead of touching vault/crypto code directly.

## 3. Built-in UI mode

```ts
// src/main.ts
import { createApp } from 'vue';
import { createHdWalletPlugin } from '@hd-wallet/wallet-vue';
import '@hd-wallet/wallet-vue/style.css';
import App from './App.vue';
import { walletService } from './wallet';

createApp(App)
  .use(createHdWalletPlugin({ service: walletService }))
  .mount('#app');
```

```vue
<!-- src/App.vue -->
<script setup lang="ts">
import { HdWalletPanel } from '@hd-wallet/wallet-vue';
</script>

<template>
  <HdWalletPanel />
</template>
```

This gives the host a full P0 flow:

- create / import / unlock
- recovery-phrase backup gate
- HD account creation
- imported private-key management
- export/remove behind fresh password

## 4. Headless service mode

When the host wants its own UI, call the service directly:

```ts
import { walletService } from './wallet';

await walletService.auth.unlock({ password: form.password });

const selected = await walletService.accounts.selectedAccount();
const accounts = await walletService.accounts.listAccounts();

await walletService.accounts.createHdAccount({ name: 'Trading 2' });
```

Subscribe to public service events when the host UI should stay in sync without manual refreshes:

```ts
const unsubscribe = walletService.events.subscribe((event) => {
  if (
    event.type === 'unlocked' ||
    event.type === 'locked' ||
    event.type === 'accountsChanged' ||
    event.type === 'selectedAccountChanged' ||
    event.type === 'backupChanged' ||
    event.type === 'reset'
  ) {
    void refreshHostWalletState();
  }
});

unsubscribe();
```

Typed subscriptions are also available:

```ts
const stop = walletService.events.on('accountsChanged', ({ accounts, selected }) => {
  renderAccountMenu(accounts, selected);
});
```

Discovery / recovery:

```ts
const discovered = await walletService.accounts.discoverHdAccounts({
  gapLimit: 5,
  maxScan: 20
});

await walletService.accounts.recoverHdAccounts({
  hdIndexes: discovered.candidates
    .filter((candidate) => candidate.used && !candidate.alreadyAdded)
    .map((candidate) => candidate.hdIndex)
});
```

Recommended boundary:

- host UI owns forms, routing, and product-specific copy
- `wallet-service` owns auth/account rules
- `wallet-core` stays internal to the service layer
- secrets only leave the boundary through explicit `peekMnemonicForBackup()` and `exportPrivateKey()`

For Vue host UIs, use the smaller headless composables when you do not need the full default panel:

```vue
<script setup lang="ts">
import { useWalletAccounts, useWalletAuth, useWalletSigning } from '@hd-wallet/wallet-vue';

const auth = useWalletAuth();
const walletAccounts = useWalletAccounts();
const signing = useWalletSigning();

async function signHostMessage() {
  await signing.signMessage({ message: 'hello from host' });
}
</script>
```

These composables subscribe to `service.events`; auth/account public state updates after setup, unlock, lock, account mutation, backup confirmation, reset, and auto-lock.

## 5. Signing with approval queue

```ts
import {
  createLocalApprovalController,
  createWalletService,
  IndexedDbStorageAdapter
} from '@hd-wallet/wallet-service';

export const approval = createLocalApprovalController();

export const walletService = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'host-wallet-vault' }),
  approvalRequester: approval,
  approvalTimeoutMs: 60_000
});
```

```vue
<script setup lang="ts">
import { WalletApprovalModal } from '@hd-wallet/wallet-vue';
import { approval } from './wallet';
</script>

<template>
  <WalletApprovalModal :controller="approval" />
</template>
```

After that, host code can call:

```ts
await walletService.sign.signMessage({ message: 'hello world' });
await walletService.sign.signTypedData({ ...typedData });
await walletService.sign.signTransaction({ transaction });
```

Queue strategy:

- only one approval is active at a time
- later requests wait FIFO
- rejection maps to `USER_REJECTED`
- timeout maps to `APPROVAL_TIMEOUT`

## 6. Add chain balance / transfer

With `viem`, the host can use the helper adapter:

```ts
import { createPublicClient, http } from 'viem';
import { mainnet } from 'viem/chains';
import { createViemChainClient, createWalletService, IndexedDbStorageAdapter } from '@hd-wallet/wallet-service';

const publicClient = createPublicClient({
  chain: mainnet,
  transport: http(import.meta.env.VITE_RPC_URL)
});

const service = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'host-wallet-vault' }),
  chainClient: createViemChainClient(publicClient)
});
```

Or provide the adapter manually:

```ts
const service = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'host-wallet-vault' }),
  chainClient: {
    chainId: 1,
    getBalance: async ({ address }) => publicClient.getBalance({ address }),
    getTransactionCount: async ({ address }) => publicClient.getTransactionCount({ address }),
    estimateGas: async (request) => publicClient.estimateGas(request),
    estimateFees: async () => publicClient.estimateFeesPerGas(),
    sendRawTransaction: async ({ serializedTransaction }) =>
      publicClient.sendRawTransaction({ serializedTransaction })
  }
});
```

```ts
const balance = await service.chain.getBalance();

const sent = await service.chain.transferNative({
  to: '0x00000000000000000000000000000000000000aa',
  value: 1_000_000_000_000_000n
});
```

`transferNative()` reuses the same selected/explicit account signing path, so approval-enabled services will show a `signTransaction` approval before broadcast.

### Host-owned chain and token registry

The wallet vault should stay focused on secrets and account state. Chain metadata and token lists are not secret, and most host products already own them through product config, a backend, or local user settings.

Recommended split:

- `wallet-service`: signs, approves, reads balances through configured clients, and broadcasts transactions.
- host app: stores chain list, selected chain, RPC URLs, token list, and custom-chain/custom-token CRUD.

The demo starts with two built-in chains:

- Ethereum (`chainId: 1`, `ETH`)
- BSC Testnet (`chainId: 97`, `tBNB`)

Both built-in demo chains are wired to real JSON-RPC clients for native balance reads and transaction broadcast, and the UI labels them as `Real balance`. The default BSC Testnet endpoint can be overridden with `VITE_BSC_TESTNET_RPC_URL`; Ethereum can be overridden with `VITE_ETHEREUM_RPC_URL`.

It then lets the host add, view, edit, delete, and select custom EVM chains. Built-in chains remain selectable but cannot be deleted. When a custom chain has an RPC URL, the demo validates `eth_chainId` before saving so the configured Chain ID cannot silently point at the wrong network. Deleting the selected custom chain falls back to BSC Testnet and removes custom ERC20 tokens attached to the deleted chain. A custom chain with an RPC URL uses a real `viem` public client and is labeled `Real balance`; a custom chain without an RPC URL stays in demo mock mode and is labeled `Mock balance`.

ERC20 token metadata follows the same host-owned pattern: token lists are stored by the host per chain, not in the encrypted vault. On real RPC chains, the demo automatically reads `symbol()`, `decimals()`, and `name()` from the ERC20 contract after a complete contract address is entered, verifies the same metadata again before saving a custom token, then reads balances with ERC20 `balanceOf`. On mock chains, token metadata is entered manually and balances/transfers stay in the demo mock state.

```ts
import {
  createViemChainClient,
  createViemTokenClient,
  createWalletService,
  IndexedDbStorageAdapter
} from '@hd-wallet/wallet-service';

const service = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'host-wallet-vault' }),
  defaultChainId: 1,
  chainClients: [
    { chainId: 1, name: 'Ethereum', client: createViemChainClient(mainnetClient, { chainId: 1 }) },
    { chainId: 97, name: 'BSC Testnet', client: createViemChainClient(bscTestnetClient, { chainId: 97 }) }
  ],
  tokenClient: createViemTokenClient(mainnetClient)
});

const token = {
  chainId: 1,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'TOKEN',
  decimals: 18
} as const;

await service.tokens.getBalance({ token });
await service.tokens.transfer({
  token,
  to: '0x00000000000000000000000000000000000000aa',
  amount: 1_000_000_000_000_000_000n,
  chainId: 1
});
```

If the host supports user-added chains at runtime, validate the RPC endpoint, persist those chain configs in host storage, and call `service.chain.addChain({ ...config, client })` before selecting or using the new chain. When a custom chain is deleted, call `service.chain.removeChain({ chainId })`, remove the host-owned chain config, and clear any host-owned token metadata for that chain. For ERC20 assets, keep token metadata in host storage and route the token client by `token.chainId` so real-RPC chains use real contract reads while mock/offline chains cannot be mistaken for live balances.

Local-service mode requires an RPC URL for custom chains because the daemon has to create a real loopback chain client. Demo mock chains remain an embedded-mode-only convenience.

## 7. Demo playground

`apps/demo` wires the same host-facing pieces together:

- `IndexedDbStorageAdapter` for durable browser vault storage
- `createLocalApprovalController()` + `WalletApprovalModal`
- real-RPC Ethereum + BSC Testnet chain configs plus custom-chain CRUD in host localStorage
- custom-chain RPC `eth_chainId` validation before saving an RPC-backed chain; local-service mode performs the same validation before writing daemon config
- custom-chain deletion that also removes host-owned custom tokens for the deleted chain
- custom-token CRUD in host localStorage, with real-chain metadata auto-detect from ERC20 `symbol()`, `decimals()`, and `name()` after a complete contract address is entered
- real native balance/transaction flows for chains with RPC URLs, and mock native flows only for custom chains without RPC URLs
- real ERC20 `balanceOf` reads and transfer broadcasts for chains with RPC URLs
- mock ERC20 token balances/faucet/transfers only for custom chains without RPC URLs
- transaction explorer links after native/ERC20 transfer when the selected chain has `blockExplorerUrl`
- encrypted activity history display with account/chain/kind/status filters, failed activity rows, and clear actions
- explicit browser confirmation before custom chain deletion, custom token deletion, or activity clearing
- a host panel that calls `service.auth`, `service.accounts`, `service.sign`, `service.chain`, `service.tokens`, and `service.activity` directly

The host panel intentionally displays only public account state, signatures, serialized transaction results, discovery candidates, and public chain/token balances. It does not read mnemonic or private-key material.

## 8. Custom storage adapter

If the host cannot use IndexedDB, provide another `VaultStorageAdapter` implementation:

```ts
import type { VaultStorageAdapter } from '@hd-wallet/wallet-core';

export class HostStorageAdapter implements VaultStorageAdapter {
  async exists() {}
  async read() {}
  async writeAtomic(_data: string) {}
  async remove() {}
}
```

`wallet-service` and `wallet-vue` do not need to change as long as the adapter obeys the same storage contract.
