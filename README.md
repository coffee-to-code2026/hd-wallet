# HD Wallet Service Kit

Embeddable EVM HD wallet service with optional Vue 3 UI. This is not a standalone wallet app; host projects integrate the service API and can reuse the Vue components when they want built-in wallet flows.

## Packages

```text
packages/shared          # errors, public types, vault schema validation
packages/wallet-core     # crypto, HD derivation, encrypted vault, account rules
packages/wallet-service  # auth/account APIs, lockout, auto-lock, storage adapters
packages/wallet-vue      # Vue plugin, composables, wallet UI components
packages/wallet-local-client # local-service HTTP/SSE/WebSocket client SDK
packages/ethers-adapter  # ethers v6 adapter over local-service EIP-1193 provider
packages/connectors      # EIP-1193/EIP-6963/wagmi/RainbowKit/WalletConnect adapters
packages/registry        # host-owned chain/token registry primitives
apps/demo                # Vite Vue playground using IndexedDbStorageAdapter
apps/docs                # lightweight docs site entry for quickstart/examples/connectors
```

## Commands

```bash
yarn install
yarn test
yarn typecheck
yarn build:packages
yarn build
yarn release:audit    # package manifest/export/readiness audit
yarn release:smoke    # pack tarballs and verify a non-workspace host build
yarn release:check    # full pre-publish gate
yarn dev              # local-service + demo frontend
yarn docs:dev         # docs site
yarn workspace @hd-wallet/demo build
yarn workspace @hd-wallet/demo dev
yarn dev:local       # local-service dev mode, token: wozijidetoken
```

E2E tests are intentionally not included in P0.

## P0 Features

- Create wallet with 12-word recovery phrase.
- Create or import 12/15/18/21/24-word recovery phrases with optional BIP39 passphrase support.
- Unlock, lock, and reset local vault.
- Change wallet password with fresh current-password verification and vault re-encryption.
- Backup gate with mnemonic quiz.
- Create HD accounts at `m/44'/60'/0'/0/<index>`.
- Import independent private keys as imported accounts.
- Add watch-only accounts for public balance tracking without signer/private-key access.
- Add hardware accounts with public device/path/xpub metadata and an injected signer adapter.
- Add agent accounts with public agent/policy metadata and an injected signer adapter.
- Rename and hide accounts.
- Export private key with fresh password.
- Remove imported accounts with fresh password.
- Encrypted local vault with structured KDF and AES-GCM blobs.
- Login lockout and auto-lock in wallet-service.
- Host-provided secure unlock adapter for OS Keychain / biometric unlock flows.
- Selected-account or explicit-account signing for message / typed data / transaction.
- Hardware account signing routes through `hardwareSigner`; no hardware private key or signer material is stored in the vault.
- Agent account signing routes through `agentSigner`; no agent private key or signer material is stored in the vault.
- Optional approval queue with `USER_REJECTED` / `APPROVAL_TIMEOUT` mapping.
- Transaction approval risk analysis for native transfers, ERC20 transfer/approve, and NFT/ERC1155 selectors.
- Host-provided ABI/simulation transaction risk analyzer hook before approval.
- Optional transaction simulator adapter that can attach balance changes, approval previews, and warnings to approval risk.
- Optional policy engine v1 for origin, action, chain, contract, risk, and spend-limit decisions.
- Encrypted activity history for signing and submitted transaction summaries, stored under the profile key.
- Minimal EIP-1193-style provider API for embedded dApp account, signing, and transaction requests.
- EIP-6963 provider announcement and wagmi/RainbowKit/WalletConnect bridge helpers through `@hd-wallet/connectors`.
- ethers v6 adapter over the local-service EIP-1193 provider.
- Standard local JSON-RPC `/rpc` endpoint for ethers `JsonRpcProvider`.
- Read-only EIP-1193 RPC passthrough for host-provided chain clients.
- Optional Vue approval modal for host-driven signing approval.
- Optional chain client adapter for balance reads and native transfer submission.
- Multi-chain registry with selected-chain APIs and configured-chain provider switching.
- Productized host-owned chain/token metadata helpers through `@hd-wallet/registry`.
- Runtime chain addition via `service.chain.addChain` and provider `wallet_addEthereumChain` with host-provided `chainClientFactory`.
- HD account discovery with gap-limit scanning and selective recovery.
- IndexedDB browser storage adapter with current/backup recovery slots.
- Node/Electron-oriented `FileStorageAdapter` and injected `TauriStorageAdapter` subpath exports.
- Vault recovery from valid backup when current JSON or encrypted payload is corrupted.
- Vault migration path for strict current v2 and legacy-shaped v2 vault files.
- Private-key reveal auto-hides after 60 seconds and copy flow reminds users to clear clipboard.

## Service Usage

```ts
import { createWalletService, IndexedDbStorageAdapter } from '@hd-wallet/wallet-service';

const service = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'my-app-wallet-vault' }),
});

await service.auth.setup({ password: 'password-123', wordCount: 12 });
const accounts = await service.accounts.listAccounts();
await service.auth.changePassword({
  currentPassword: 'password-123',
  newPassword: 'new-password-123',
});
```

## Vue Usage

```ts
import { createApp } from 'vue';
import { createWalletService, IndexedDbStorageAdapter } from '@hd-wallet/wallet-service';
import { createHdWalletPlugin, HdWalletPanel } from '@hd-wallet/wallet-vue';
import '@hd-wallet/wallet-vue/style.css';

const service = createWalletService({ storage: new IndexedDbStorageAdapter() });

createApp(App)
  .use(createHdWalletPlugin({ service }))
  .mount('#app');
```

`HdWalletPanel` provides the full P0 create/import/unlock/backup/account-management flow. Host projects can also compose lower-level components and composables.

For fuller integration docs, see:

- `docs/20-host-integration-vue.md`
- `docs/10-quickstart.md`
- `docs/21-ecosystem-connectors.md`
- `docs/22-risk-simulation-policy.md`
- `docs/23-chain-token-registry.md`
- `docs/30-api-reference.md`
- `docs/31-node-file-storage.md`
- `docs/40-release-smoke.md`
- `docs/64-release-readiness.md`
- `docs/65-compatibility-matrix.md`

## Security Boundary

- Public account APIs do not return mnemonic, encrypted key blobs, HD index, path, or private key.
- Demo storage uses IndexedDB rather than localStorage; `BrowserStorageAdapter` remains available only as a lightweight fallback.
- `exportPrivateKey` is the only API that returns plaintext private key and it requires fresh password.
- Hardware accounts are metadata-only inside the vault; device communication and signing are provided by the host through `hardwareSigner`.
- Agent accounts are metadata-only inside the vault; policy execution and signing are provided by the host through `agentSigner`.
- Activity history stores public summaries only; it does not store raw messages, typed data, serialized transactions, mnemonic, or private keys.
- Secure unlock stores the password only through the host-provided `secureUnlockAdapter`; the kit does not implement or bypass platform biometric prompts.
- `removeImportedAccount` requires fresh password.
- `changePassword` requires the current password and re-encrypts both current and backup vault slots so the previous password cannot unlock a stale backup.
- HD accounts are hidden, not physically deleted.
- UI components call wallet-service APIs; crypto and vault logic stay in wallet-core/service.

See `docs/00-aligned-requirements.md` and `docs/11-implementation-plan.md` for the aligned product and implementation plan.


## Local service / daemon

Dev shortcut:

```bash
yarn dev       # local-service + demo frontend
yarn dev:local
```

Defaults:

```text
baseUrl: http://127.0.0.1:37987
token: wozijidetoken
chain: BSC Testnet (chainId 97)
vaultDir: _workspace/local-service/vault
config: _workspace/local-service/local-service.json
approvalUiUrl: http://localhost:5173/
```


- Integration guide: `docs/60-local-service-integration.md`
- Client SDK API: `docs/61-wallet-local-client-api.md`
- Release checklist: `docs/62-local-service-release.md`
- ethers adapter: `docs/63-ethers-adapter.md`
