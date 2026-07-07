# `@hd-wallet/wallet-service`

Embeddable wallet service API for host projects.

## Includes

- auth API: setup/import/unlock/lock/reset/backup gate, including optional BIP39 passphrase
- account API: HD/imported/watch/hardware/agent accounts, select/rename/hide/export/remove
- account discovery API: `discoverHdAccounts`, `recoverHdAccounts`
- sign API: `signMessage`, `signTypedData`, `signTransaction`
- chain API: `getBalance`, `transferNative`
- multi-chain registry API: `listChains`, `selectedChain`, `addChain`, `selectChain`
- token API: ERC20 `getBalance` and `transfer`
- activity API: encrypted signing and transaction summary history
- provider API: minimal EIP-1193-style `request`, `on`, and `removeListener`
- provider read-only RPC passthrough through `chainClient.request`
- injected hardware signer adapter for hardware account message / typed data / transaction signing
- injected agent signer adapter for policy/automation-backed message / typed data / transaction signing
- transaction approval risk analysis for native transfers, token approvals, and common NFT/ERC1155 selectors
- optional host-provided ABI/simulation transaction risk analyzer before approval
- host-provided secure unlock adapter for OS Keychain / biometric flows
- unlock lockout
- auto-lock timer
- optional approval queue/controller
- memory / browser / IndexedDB / file / Tauri storage adapters

## Install

```bash
yarn add @hd-wallet/wallet-service viem
```

## Usage

```ts
import { createWalletService, IndexedDbStorageAdapter } from '@hd-wallet/wallet-service';

const service = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'host-wallet-vault' }),
  autoLockMinutes: 15
});
```

Pair it with `@hd-wallet/wallet-vue` when the host wants built-in UI.

## Optional secure unlock

`secureUnlockAdapter` lets a host wire OS Keychain, Credential Manager, Secure Enclave, or biometric prompts without putting platform SDKs inside this package.

```ts
const service = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'host-wallet-vault' }),
  secureUnlockAdapter: {
    isAvailable: async () => true,
    isEnabled: async () => keychainHasSecret(),
    storeSecret: async ({ password }) => savePasswordBehindBiometrics(password),
    loadSecret: async () => loadPasswordAfterBiometrics(),
    removeSecret: async () => removeSavedPassword()
  }
});
```

`enableSecureUnlock({ password })` verifies the fresh password before storing it through the adapter. `unlockWithSecureUnlock()` still goes through the normal vault unlock, lockout, auto-lock, and public event pipeline.

## Optional hardware signer

Hardware accounts store only public metadata such as address, device label, path, and xpub. The host provides device communication by injecting `hardwareSigner`.

```ts
const service = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'host-wallet-vault' }),
  hardwareSigner: {
    signMessage: async ({ account, message }) => ledgerSignMessage(account, message),
    signTypedData: async ({ account, ...typedData }) => ledgerSignTypedData(account, typedData),
    signTransaction: async ({ account, transaction }) => ledgerSignTransaction(account, transaction)
  }
});
```

If a hardware account signs without a configured signer, the service rejects with `HARDWARE_SIGNER_NOT_CONFIGURED` before creating an approval request.

## Optional agent signer

Agent accounts store only public metadata such as address, agent id, and policy id. The host provides policy execution and signing by injecting `agentSigner`.

```ts
const service = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'host-wallet-vault' }),
  agentSigner: {
    signMessage: async ({ account, message }) => agentSignMessage(account, message),
    signTypedData: async ({ account, ...typedData }) => agentSignTypedData(account, typedData),
    signTransaction: async ({ account, transaction }) => agentSignTransaction(account, transaction)
  }
});
```

If an agent account signs without a configured signer, the service rejects with `AGENT_SIGNER_NOT_CONFIGURED` before creating an approval request.

## Optional chain client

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

For provider-driven runtime chain addition, pass `chainClientFactory`. `wallet_addEthereumChain` validates the EIP-3085-style request, builds `WalletChainInfo`, asks the host for a client, and adds it to the in-memory registry.

## Optional approval flow

```ts
import {
  createLocalApprovalController,
  createWalletService,
  IndexedDbStorageAdapter
} from '@hd-wallet/wallet-service';

const approval = createLocalApprovalController();

const service = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'host-wallet-vault' }),
  approvalRequester: approval,
  approvalTimeoutMs: 60_000
});
```

## Node / Electron file storage

```ts
import { FileStorageAdapter } from '@hd-wallet/wallet-service/file-storage';

const storage = new FileStorageAdapter({
  dir: '/secure/app-data',
  name: 'wallet-vault'
});
```

## Tauri storage

```ts
import { TauriStorageAdapter } from '@hd-wallet/wallet-service/tauri-storage';
```
