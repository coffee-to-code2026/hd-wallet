# Compatibility Matrix

This matrix records what the current release candidate supports, how it is verified, and what still needs live ecosystem validation.

Status meanings:

- **Verified**: covered by unit/build/release smoke or manual browser smoke in this repo.
- **Implemented**: public API exists and is documented, but still needs more live third-party dApp validation.
- **Host-owned**: intentionally delegated to the integrating product.
- **Future**: not in the current default scope.

## Runtime / host compatibility

| Surface | Status | Evidence | Notes |
| --- | --- | --- | --- |
| Vue 3 + Vite embedded UI | Verified | `@hd-wallet/wallet-vue`, `apps/demo`, browser smoke, `yarn workspace @hd-wallet/demo build`, release smoke app | Default UI remains optional. |
| Headless service API | Verified | `examples/headless-service/wallet.ts`, unit tests, API docs | Recommended for host-owned UI. |
| Browser IndexedDB storage | Verified | `IndexedDbStorageAdapter` tests, demo usage | Default browser demo storage. |
| Browser localStorage fallback | Implemented | `BrowserStorageAdapter` docs/API | Lightweight fallback only. |
| Node/Electron file storage | Verified | `FileStorageAdapter` tests, `@hd-wallet/wallet-service/file-storage` export audit | Node-only subpath; not imported by browser smoke. |
| Tauri injected storage | Verified | `TauriStorageAdapter` tests, `@hd-wallet/wallet-service/tauri-storage` export audit | Host injects Tauri storage functions. |
| local-service loopback daemon | Verified | HTTP route tests, `@hd-wallet/local-service smoke`, build | Loopback + bearer/query token boundary. |
| local-service client SDK | Verified | unit tests, release smoke imports `@hd-wallet/wallet-local-client` and `./ipc` | Covers HTTP/SSE/WebSocket/IPC shapes. |
| ethers v6 | Verified | `@hd-wallet/ethers-adapter` tests and release smoke imports | BrowserProvider and JsonRpcProvider helpers. |

## Wallet capability compatibility

| Capability | Status | Evidence | Notes |
| --- | --- | --- | --- |
| Create/import/unlock/lock/reset | Verified | core/service tests, browser smoke | Reset requires fresh password + confirmation. |
| Change password / re-encrypt | Verified | core/service/local-client/local-service tests, browser smoke | Re-encrypts current/backup slots. |
| HD accounts | Verified | core tests | Path: `m/44'/60'/0'/0/<index>`. |
| Imported private keys | Verified | core/service tests | Export/remove require fresh password. |
| Watch-only accounts | Verified | service tests | Metadata-only. |
| Hardware accounts | Implemented | service tests | Metadata + injected host signer; built-in Ledger/Trezor transport is future/host-owned. |
| Agent accounts | Implemented | service tests | Metadata + injected host signer/policy boundary. |
| Activity history | Verified | service tests | Encrypted profile-key public summaries. |
| Secure unlock adapter | Verified | service tests | Host-owned Keychain/biometric integration. |

## Chain / token compatibility

| Surface | Status | Evidence | Notes |
| --- | --- | --- | --- |
| EVM-only scope | Verified | aligned requirements, package APIs | Non-EVM multi-chain is out of scope. |
| Built-in Ethereum + BSC Testnet | Verified | `@hd-wallet/registry`, demo, tests | Initial default chain set. |
| Custom chain CRUD | Verified | demo wallet tests, registry docs | Host-owned metadata, not encrypted vault. |
| ERC20 token CRUD | Verified | demo wallet tests, registry docs | Host-owned metadata, not encrypted vault. |
| Native transfer | Verified | service/demo tests | Goes through signing/approval pipeline when configured. |
| ERC20 transfer | Verified | service/demo tests | Uses token client / approval path. |
| Token discovery | Future | competitor gap docs | Not default scope yet. |
| NFT display / spam filtering | Future | competitor gap docs | Not default scope yet. |

## dApp / connector compatibility

| Surface | Status | Evidence | Notes |
| --- | --- | --- | --- |
| EIP-1193 provider | Verified | connectors tests, release smoke imports, service provider tests | Minimal account/signing/transaction/RPC passthrough. |
| viem wallet client transport | Verified | `createHdWalletViemTransport` tests and release smoke app build | Uses viem `custom(provider, config)`. |
| wagmi connector | Verified | connectors tests and release smoke app build | Host passes wagmi `createConnector`. |
| RainbowKit custom wallet shape | Verified | release smoke app build | Wrapper over wagmi connector shape. |
| EIP-6963 announcement | Verified | connectors tests and release smoke app build | Announces provider and responds to request event. |
| WalletConnect WalletKit bridge | Implemented | connector tests/docs/examples | Needs live WalletKit + dApp matrix before public ecosystem claim. |
| ethers BrowserProvider | Verified | ethers-adapter tests and release smoke imports | Over local-service provider. |
| ethers JsonRpcProvider | Verified | ethers-adapter docs and release smoke imports | Uses `/rpc` with token in URL or Authorization header. |

## Live ecosystem matrix to run before broader launch

These are not blockers for an internal/alpha SDK release, but should be run before claiming broad ecosystem compatibility:

| Ecosystem | Scenario | Target result |
| --- | --- | --- |
| viem | `createWalletClient` connect/sign/send transaction in a small external app | Provider request path signs through wallet-service. |
| wagmi | connect/disconnect/account/chain hooks in a small external app | wagmi state reflects provider accounts/chain. |
| EIP-6963 | wallet discovery request/announce in a dApp shell | dApp sees HD Wallet Service Kit provider. |
| WalletConnect | Pair WalletKit with a test dApp and approve/reject session requests | Requests route to approval/signing boundary. |
| ethers | BrowserProvider signer + JsonRpcProvider RPC in external app | Local-service token and event bridge work. |

## Current release recommendation

The project is ready for a first internal/alpha package release after `yarn release:check` passes. For a public stable release, add the live ecosystem matrix above and decide whether to pin runtime crypto/wallet dependencies to exact versions.
