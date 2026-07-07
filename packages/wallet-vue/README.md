# `@hd-wallet/wallet-vue`

Optional Vue 3 plugin, composables, and UI for HD Wallet Service Kit.

## Install

```bash
yarn add @hd-wallet/wallet-vue @hd-wallet/wallet-service vue viem
```

## Usage

```ts
import { createApp } from 'vue';
import {
  createLocalApprovalController,
  createWalletService,
  IndexedDbStorageAdapter
} from '@hd-wallet/wallet-service';
import {
  HdWalletPanel,
  WalletApprovalModal,
  createHdWalletPlugin
} from '@hd-wallet/wallet-vue';
import '@hd-wallet/wallet-vue/style.css';

const approval = createLocalApprovalController();
const service = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'host-wallet-vault' }),
  approvalRequester: approval
});

createApp({
  components: { HdWalletPanel, WalletApprovalModal },
  template: `
    <HdWalletPanel />
    <WalletApprovalModal :controller="approval" />
  `,
  setup() {
    return { approval };
  }
})
  .use(createHdWalletPlugin({ service }))
  .mount('#app');
```

Use the plugin + headless composables when you want custom host UI plus optional built-in components:

- `useWallet()` — combined public wallet snapshot.
- `useWalletAuth()` — initialization, password unlock, secure unlock, lock, backup status, setup/reset helpers.
- `useWalletAccounts()` — public account list, selected account, account mutation helpers.
- `useWalletSigning()` — `signMessage`, `signTypedData`, `signTransaction`.
- `useWalletChain()` — chain registry, runtime chain addition, balance read, and native transfer through injected chain clients.
- `useWalletActivity()` — encrypted signing and submitted transaction summary history.

All stateful composables subscribe to `service.events` and refresh after wallet state changes.

`HdWalletPanel` already includes built-in HD account discovery entry points. `DiscoverHdAccountsModal` is also exported separately when the host wants to place discovery in a custom flow.
