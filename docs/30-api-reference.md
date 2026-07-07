# API Reference

## `service.auth`

- `isInitialized()`
- `isUnlocked()`
- `setup({ password, wordCount?, passphrase? })`
- `setupFromMnemonic({ password, mnemonic, passphrase? })`
- `unlock({ password })`
- `unlockWithSecureUnlock()`
- `lock()`
- `changePassword({ currentPassword, newPassword })`
- `resetDevice({ password, confirmation })`
- `isSecureUnlockEnabled()`
- `enableSecureUnlock({ password })`
- `disableSecureUnlock()`
- `isBackedUp()`
- `peekMnemonicForBackup({ password })`
- `confirmBackup()`

`wordCount` supports `12 | 15 | 18 | 21 | 24`. When `passphrase` is provided, it is encrypted with the same secret-material boundary as the recovery phrase. Host apps must make users back up both the recovery phrase and the passphrase because the same phrase without the passphrase derives a different account.

`peekMnemonicForBackup({ password })` requires a fresh password before revealing a still-unconfirmed recovery phrase. The first `setup()` response may still hand the generated mnemonic directly to the backup UI; later reveals after refresh, lock, or reconnect must call `peekMnemonicForBackup` with the fresh password.

`resetDevice({ password, confirmation })` requires the current password and the exact confirmation text `ERASE LOCAL VAULT`. This is intentionally not routed through signing approval because reset is a local destructive action, not a signing request.

`changePassword({ currentPassword, newPassword })` requires the current password as a fresh step-up check, then re-encrypts mnemonic material, imported private keys, and encrypted activity with new wallet/profile salts. Shipped storage adapters overwrite both current and backup slots during this operation so the previous password cannot unlock a stale backup. If secure unlock is enabled, wallet-service best-effort updates the host-provided secure unlock secret to the new password; if that sync fails, it attempts to remove the old secret.

The current P0/P1 design does not expose a one-time backup reveal token. Fresh password is the active step-up boundary for backup reveal; a future reveal-token design can be added as a scoped session wrapper if host UX needs it, but it should not replace fresh-password verification.

## `createWalletService(options)`

Common options:

- `storage`
- `crypto`
- `kdfParams`
- `autoLockMinutes`
- `chainClient`
- `chainClientFactory`
- `chainClients`
- `defaultChainId`
- `tokenClient`
- `hardwareSigner`
- `secureUnlockAdapter`
- `transactionRiskAnalyzer`
- `transactionSimulator`
- `policyEngine`
- `approvalRequester`
- `approvalTimeoutMs`
- `createActivityId`

`hardwareSigner` is required only when signing with `hardware` accounts. It is an injected host adapter, so physical device communication stays outside `wallet-core` and `wallet-service`.

```ts
type WalletHardwareSigner = {
  signMessage(input: { account: PublicAccount; message: SignableMessage }): Promise<Hex>;
  signTypedData(input: { account: PublicAccount } & TypedDataDefinition): Promise<Hex>;
  signTransaction(input: { account: PublicAccount; transaction: TransactionSerializable }): Promise<Hex>;
};
```

`agentSigner` follows the same external-signer boundary for `agent` accounts. It is host-provided and should encapsulate any policy engine, remote signer, or automation runtime.

`secureUnlockAdapter` is optional and host-provided. It is the integration point for OS Keychain, Credential Manager, Secure Enclave, or biometric prompts:

```ts
type WalletSecureUnlockAdapter = {
  isAvailable?(): Promise<boolean>;
  isEnabled?(): Promise<boolean>;
  storeSecret(input: { password: string }): Promise<void>;
  loadSecret(): Promise<string>;
  removeSecret(): Promise<void>;
};
```

`enableSecureUnlock({ password })` requires the vault to be unlocked and verifies the fresh password before calling `storeSecret`. `unlockWithSecureUnlock()` calls `loadSecret()` and then follows the same vault unlock, login lockout, auto-lock, and public event path as password unlock. If the adapter is missing or unavailable, stable errors are `SECURE_UNLOCK_NOT_CONFIGURED` or `SECURE_UNLOCK_UNAVAILABLE`.

## `service.accounts`

- `listAccounts({ includeHidden? })`
- `selectedAccount()`
- `selectAccount({ accountId })`
- `createHdAccount({ name? })`
- `discoverHdAccounts({ startIndex?, gapLimit?, maxScan? })`
- `recoverHdAccounts({ hdIndexes })`
- `importPrivateKey({ privateKey, name? })`
- `addWatchAccount({ address, name? })`
- `addHardwareAccount({ address, name?, device, path?, xpub? })`
- `addAgentAccount({ address, name?, agentId, policyId? })`
- `renameAccount({ accountId, name })`
- `hideAccount({ accountId, hidden })`
- `removeImportedAccount({ accountId, password })`
- `removeWatchAccount({ accountId })`
- `removeHardwareAccount({ accountId })`
- `removeAgentAccount({ accountId })`
- `exportPrivateKey({ accountId, password })`

`exportPrivateKey({ accountId, password })` and `removeImportedAccount({ accountId, password })` both require a fresh password. Wrong fresh-password attempts are counted by the same service lockout guard used by unlock and backup reveal, so repeated failures temporarily block additional password verification.

Account types:

- `hd`: derived from the encrypted recovery phrase.
- `imported`: backed by an encrypted private key.
- `watch`: public address only; balance reads work, while signing and private-key export reject with `NO_PRIVATE_KEY`.
- `hardware`: public hardware-account metadata only; signing is delegated to `hardwareSigner`, and private-key export rejects with `NO_PRIVATE_KEY`.
- `agent`: public agent-account metadata only; signing is delegated to `agentSigner`, and private-key export rejects with `NO_PRIVATE_KEY`.

### `discoverHdAccounts()` result

Returns:

```ts
type HdDiscoveryResult = {
  startIndex: number;
  scannedCount: number;
  gapLimit: number;
  maxScan: number;
  stoppedBy: 'gapLimit' | 'maxScan';
  candidates: Array<{
    hdIndex: number;
    path: string;
    address: `0x${string}`;
    alreadyAdded: boolean;
    balance: bigint;
    transactionCount: number;
    used: boolean;
  }>;
};
```

Discovery requires `chainClient`.

## `service.sign`

- `signMessage({ accountId?, message })`
- `signTypedData({ accountId?, ...typedData })`
- `signTransaction({ accountId?, transaction })`

If `approvalRequester` is configured, signing may reject with:

- `USER_REJECTED`
- `APPROVAL_TIMEOUT`

When the target account is `hardware`, signing first verifies that `hardwareSigner` is configured. If it is missing, signing rejects with `HARDWARE_SIGNER_NOT_CONFIGURED` before creating an approval request.

When the target account is `agent`, signing first verifies that `agentSigner` is configured. If it is missing, signing rejects with `AGENT_SIGNER_NOT_CONFIGURED` before creating an approval request.

Transaction approval requests include `payload.risk`, a best-effort local analysis of the transaction calldata:

```ts
type WalletTransactionRisk = {
  level: 'low' | 'medium' | 'high' | 'unknown';
  kind:
    | 'nativeTransfer'
    | 'contractCall'
    | 'erc20Transfer'
    | 'erc20Approve'
    | 'erc721Approve'
    | 'erc721SetApprovalForAll'
    | 'erc721Transfer'
    | 'erc1155SetApprovalForAll'
    | 'erc1155Transfer'
    | 'erc1155BatchTransfer'
    | 'unknown';
  summary: string;
  warnings: string[];
};
```

The analyzer recognizes native transfers, ERC20 `transfer` / `approve`, ERC721 approvals and transfers, and ERC1155 transfer selectors. Unlimited ERC20 approvals and NFT approval-for-all calls are marked `high`. Unknown contract calls are marked `unknown` so hosts can show extra caution.

Hosts that need full ABI decoding or simulation can pass `transactionRiskAnalyzer`. wallet-service runs the built-in local analyzer first, then calls the host analyzer with `{ account, transaction, chainId, localRisk }`; the returned risk is what appears in the approval request and activity history.

Hosts that need pre-approval simulation can pass `transactionSimulator`. wallet-service still runs the built-in local analyzer first, calls the simulator only when configured, attaches the returned simulation summary to `risk.simulation`, and forwards it to `transactionRiskAnalyzer` as `{ simulation }`. When no simulator is configured, the existing risk payload remains unchanged.

Hosts can pass `policyEngine` for v1 policy decisions. The engine receives public account/request context and can return `allow`, `warn`, or `deny`. A `deny` decision rejects before approval with `POLICY_VIOLATION`; `warn` continues and surfaces warnings in the approval UI. If `policyEngine` is omitted, existing approval request shape and signing behavior are preserved. `@hd-wallet/wallet-service` exports `createLocalPolicyEngine()` for origin, action, chain, contract, risk-level, and spend-limit rules.

## `service.chain`

- `listChains()`
- `selectedChain()`
- `addChain({ chainId, name?, nativeCurrency?, rpcUrl?, client })`
- `removeChain({ chainId })`
- `selectChain({ chainId })`
- `getBalance({ accountId?, chainId? })`
- `transferNative({ accountId?, to, value, data?, chainId?, nonce?, gas?, gasPrice?, maxFeePerGas?, maxPriorityFeePerGas? })`

Chain features require either a single `chainClient` or a `chainClients` registry. `defaultChainId` selects the initial active chain when multiple clients are configured. Calls that accept `chainId` use that chain explicitly; otherwise they use the selected chain.

`addChain()` adds a runtime in-memory chain config. For provider `wallet_addEthereumChain`, configure `chainClientFactory(chainInfo)` so the host can create a `WalletChainClient` from the requested chain metadata. Without a factory, `wallet_addEthereumChain` rejects with `CHAIN_SWITCH_UNSUPPORTED`.

`removeChain()` removes a runtime chain config and returns the new selected chain. If the deleted chain was selected, wallet-service falls back to the first remaining configured chain, emits `chainChanged`, and emits the provider `chainChanged` payload for the fallback chain. Host apps should also remove their own persisted chain config and any custom token metadata for the deleted chain.

`@hd-wallet/wallet-service` also exports `createViemChainClient(publicClient, { chainId? })` for host apps already using `viem` public clients.

```ts
const service = createWalletService({
  defaultChainId: 1,
  chainClients: [
    { chainId: 1, name: 'Mainnet', client: createViemChainClient(mainnetClient, { chainId: 1 }) },
    { chainId: 137, name: 'Polygon', client: createViemChainClient(polygonClient, { chainId: 137 }) }
  ]
});
```

`WalletChainClient` can optionally expose `request({ method, params? })`. The provider uses that hook only for explicitly allowlisted read-only RPC passthrough; signing, account exposure, transaction submission, and chain switching stay inside wallet-service.

## `service.tokens`

- `getBalance({ accountId?, token })`
- `transfer({ accountId?, token, to, amount, chainId?, nonce?, gas?, gasPrice?, maxFeePerGas?, maxPriorityFeePerGas? })`

Token features require `tokenClient`; token transfer also uses the configured `chainClient` signing and broadcast pipeline. `@hd-wallet/wallet-service` exports `createViemTokenClient(publicClient)` for ERC20 `balanceOf` reads. Hosts that support multiple chains should route token reads by `token.chainId` to the matching public client.

`service.tokens` does not persist a token list. Token metadata is host/user configuration, not encrypted vault state. Store built-in and custom ERC20 assets in the host app, then pass the selected `token` object into `getBalance()` or `transfer()`. If the chain has a real RPC URL, the host can auto-detect metadata with the ERC20 `symbol()`, `decimals()`, and `name()` methods before saving the token; offline/mock chains should use explicit manual metadata.

The demo follows this split: Ethereum and BSC Testnet are built in, custom EVM chains have host-level CRUD, and ERC20 token metadata has host-level CRUD per chain. The demo validates custom-chain RPC `eth_chainId` before saving RPC-backed chains, calls `removeChain()` when deleting a custom chain, and removes host-owned custom tokens when their custom chain is deleted. Real-RPC chains show real ERC20 balances and send real ERC20 transfers; mock chains use mock ERC20 balances, mock faucet, and mock transfer bookkeeping only. Native and ERC20 transfer results can be linked to `blockExplorerUrl + /tx/<hash>` by the host UI.

## `service.activity`

- `list({ accountId?, chainId?, kind?, status?, limit? })`
- `clear({ accountId?, chainId? })`

Activity history is encrypted with the vault profile key and persists across lock/unlock. It records successful signing, submitted transaction summaries, and failed signing/transfer attempts after a public account has been resolved:

- `signMessage`
- `signTypedData`
- `signTransaction`
- `transferNative`
- `transferToken`
- `sendTransaction`

`status` can be `signed`, `submitted`, or `failed`. Failed records include a stable public error code/message when available.

Records include public fields such as account, chain id, transaction hash, token metadata, amount strings, transaction recipient, nonce, data selector, transaction risk summary, and public error summary. They do not store raw message text, raw typed data, serialized transactions, mnemonic, private key, or signer material.

The demo host panel renders this API as a history list with account, chain, kind, status, and limit filters. `clear()` currently scopes deletion by account and/or chain; kind/status are list filters only.

## `service.provider`

- `request({ method, params? })`
- `on(event, listener)`
- `removeListener(event, listener)`

The provider is a minimal EIP-1193-style surface for embedded dApp flows. It reuses the same selected-account, approval, signing, and chain-client pipeline as the rest of `wallet-service`.

`request()` accepts optional public context:

```ts
type WalletRequestContext = {
  origin?: string;
  name?: string;
  icon?: string;
};
```

Context is used only for approval display, risk adapters, and policy decisions. It must not contain mnemonic, private key, signer, or other secret material.

Supported request methods:

- `eth_accounts`
- `eth_requestAccounts`
- `eth_chainId`
- `net_version`
- `personal_sign`
- `eth_signTypedData`
- `eth_signTypedData_v4`
- `eth_getBalance`
- `eth_getTransactionCount`
- `eth_estimateGas`
- `eth_sendRawTransaction`
- `eth_sendTransaction`
- `wallet_addEthereumChain`
- `wallet_switchEthereumChain`

Supported read-only passthrough methods when `chainClient.request` is configured:

- `web3_clientVersion`
- `eth_blockNumber`
- `eth_call`
- `eth_feeHistory`
- `eth_gasPrice`
- `eth_getBlockByHash`
- `eth_getBlockByNumber`
- `eth_getBlockTransactionCountByHash`
- `eth_getBlockTransactionCountByNumber`
- `eth_getCode`
- `eth_getFilterChanges`
- `eth_getFilterLogs`
- `eth_getLogs`
- `eth_getProof`
- `eth_getStorageAt`
- `eth_getTransactionByBlockHashAndIndex`
- `eth_getTransactionByBlockNumberAndIndex`
- `eth_getTransactionByHash`
- `eth_getTransactionReceipt`
- `eth_hashrate`
- `eth_maxPriorityFeePerGas`
- `eth_mining`
- `eth_protocolVersion`
- `eth_syncing`

Supported provider events:

- `accountsChanged`
- `chainChanged`

Provider account exposure includes signable `hd`, `imported`, `hardware`, and `agent` accounts. `watch` accounts are intentionally excluded because they cannot sign. `wallet_switchEthereumChain` can switch to any configured or runtime-added chain. `wallet_addEthereumChain` requires `chainClientFactory` because wallet-service does not create RPC clients by itself. Unsupported non-allowlisted RPC methods reject with `UNSUPPORTED_METHOD`.

## `service.events`

- `on(type, listener)`
- `subscribe(listener)`

Event names:

- `unlocked`
- `locked`
- `reset`
- `accountsChanged`
- `selectedAccountChanged`
- `backupChanged`
- `chainChanged`
- `activityChanged`

Events only carry public state such as `PublicAccount[]`, selected public account, backup status, chain state, and activity summaries. They never include mnemonic, private key, signer, raw signing payloads, or vault internals.

## Cross-cutting errors

Stable error codes include:

- `LOCKED`
- `BAD_PASSWORD`
- `LOCKED_OUT`
- `INVALID_PASSWORD`
- `INVALID_MNEMONIC`
- `INVALID_PRIVATE_KEY`
- `ACCOUNT_EXISTS`
- `NO_SUCH_ACCOUNT`
- `NO_SELECTED_ACCOUNT`
- `NO_HD_SEED`
- `ALREADY_BACKED_UP`
- `CANNOT_REMOVE_HD`
- `NO_PRIVATE_KEY`
- `BAD_ADDRESS`
- `CHAIN_CLIENT_NOT_CONFIGURED`
- `TOKEN_CLIENT_NOT_CONFIGURED`
- `HARDWARE_SIGNER_NOT_CONFIGURED`
- `AGENT_SIGNER_NOT_CONFIGURED`
- `SECURE_UNLOCK_NOT_CONFIGURED`
- `SECURE_UNLOCK_UNAVAILABLE`
- `UNSUPPORTED_METHOD`
- `BAD_REQUEST`
- `CHAIN_SWITCH_UNSUPPORTED`
- `USER_REJECTED`
- `APPROVAL_TIMEOUT`
- `EMPTY_NAME`
- `VAULT_EXISTS`
- `VAULT_NOT_INITIALIZED`
- `UNSUPPORTED_VAULT`
- `VAULT_CORRUPTED`

Common handling guidance:

- `LOCKED`: send the user through unlock.
- `BAD_PASSWORD`: show an inline password error; do not reveal whether vault material exists beyond the current flow.
- `LOCKED_OUT`: respect `retryAfterMs` when present.
- `USER_REJECTED`: treat as a normal cancellation.
- `APPROVAL_TIMEOUT`: allow retry from the host action.
- `CHAIN_CLIENT_NOT_CONFIGURED`: configure `chainClient` before balance, transfer, or discovery flows.
- `SECURE_UNLOCK_NOT_CONFIGURED`: configure `secureUnlockAdapter` before secure unlock flows.
- `SECURE_UNLOCK_UNAVAILABLE`: let the user fall back to password unlock.

## Storage adapters

Browser-facing:

- `MemoryStorageAdapter`
- `BrowserStorageAdapter`
- `IndexedDbStorageAdapter`

Node-facing:

- `FileStorageAdapter` from `@hd-wallet/wallet-service/file-storage`
- `TauriStorageAdapter` from `@hd-wallet/wallet-service/tauri-storage`

## Vault Migration

`@hd-wallet/shared` exports `migrateVaultFile(input)` for vault schema normalization. `wallet-core` uses this migration path during unlock before decrypting the vault.

Current migration support:

- strict current `version: 2` vaults pass through unchanged.
- legacy-shaped v2 vaults with fields such as `nextHdIndex`, `hdBackedUp`, `scryptN`, `selected`, and AES-GCM blobs without `alg` are migrated into the current strict v2 schema.
- unsupported versions reject with `UNSUPPORTED_VAULT`.

If a migrated vault unlocks successfully, `wallet-core` persists the normalized current schema back through the configured storage adapter.

## `@hd-wallet/wallet-vue` headless composables

- `useWallet()` — combined public wallet snapshot.
- `useWalletAuth()` — auth/setup/backup/secure-unlock state and helpers.
- `useWalletAccounts()` — public account list and account mutation helpers.
- `useWalletSigning()` — signing helpers that reuse the configured approval requester.
- `useWalletChain()` — chain registry, runtime chain addition, selected-chain, balance, and native-transfer helpers.
- `useWalletActivity()` — activity history filters and clearing helpers.

The composables call `wallet-service` APIs and subscribe to `service.events`; they do not implement crypto or signer logic in Vue.
