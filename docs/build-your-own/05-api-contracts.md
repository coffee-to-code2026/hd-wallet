# 05. API 契约

这份 API 可以映射到 Electron IPC、Tauri command、本地 HTTP、移动端 native bridge。

## 1. Error codes

```ts
type WalletErrorCode =
  | 'VAULT_EXISTS'
  | 'VAULT_NOT_INITIALIZED'
  | 'UNSUPPORTED_VAULT'
  | 'BAD_PASSWORD'
  | 'LOCKED_OUT'
  | 'LOCKED'
  | 'INVALID_MNEMONIC'
  | 'INVALID_PRIVATE_KEY'
  | 'ACCOUNT_EXISTS'
  | 'NO_SUCH_ACCOUNT'
  | 'NO_SELECTED_ACCOUNT'
  | 'NO_HD_SEED'
  | 'ALREADY_BACKED_UP'
  | 'CANNOT_REMOVE_HD'
  | 'NO_PRIVATE_KEY'
  | 'BAD_ADDRESS'
  | 'USER_REJECTED'
  | 'APPROVAL_TIMEOUT';
```

建议错误结构：

```ts
type WalletError = {
  code: WalletErrorCode;
  message: string;
  retryAfterMs?: number;
};
```

## 2. Public types

```ts
type PublicAccount = {
  id: string;
  name: string;
  address: string;
  type: 'hd' | 'imported' | 'watch';
  hidden?: boolean;
};

type SetupResult = {
  mnemonic: string;
  account: PublicAccount;
};

type SetupFromMnemonicResult = {
  account: PublicAccount;
};
```

## 3. Auth API

```ts
interface WalletAuthApi {
  isInitialized(): Promise<boolean>;
  isUnlocked(): Promise<boolean>;

  setup(input: {
    password: string;
    wordCount?: 12 | 24;
  }): Promise<SetupResult>;

  setupFromMnemonic(input: {
    password: string;
    mnemonic: string;
    passphrase?: string;
  }): Promise<SetupFromMnemonicResult>;

  unlock(input: { password: string }): Promise<{ ok: true }>;
  lock(): Promise<{ ok: true }>;
  changePassword(input: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ ok: true }>;
  resetDevice(input: {
    password: string;
    confirmation: 'ERASE LOCAL VAULT';
  }): Promise<{ ok: true }>;

  isBackedUp(): Promise<boolean>;
  peekMnemonicForBackup(input: { password: string }): Promise<string>;
  confirmBackup(input?: { checkedAt: number }): Promise<{ ok: true }>;
}
```

## 4. Account API

```ts
interface WalletAccountApi {
  listAccounts(input?: { includeHidden?: boolean }): Promise<PublicAccount[]>;
  selectedAccount(): Promise<PublicAccount | null>;
  selectAccount(input: { accountId: string }): Promise<PublicAccount>;

  createHdAccount(input?: { name?: string }): Promise<PublicAccount>;
  importPrivateKey(input: { privateKey: string; name?: string }): Promise<PublicAccount>;

  renameAccount(input: { accountId: string; name: string }): Promise<PublicAccount>;
  hideAccount(input: { accountId: string; hidden: boolean }): Promise<PublicAccount>;

  removeImportedAccount(input: {
    accountId: string;
    password: string;
  }): Promise<{ ok: true }>;

  exportPrivateKey(input: {
    accountId: string;
    password: string;
  }): Promise<{ privateKey: string }>;
}
```

## 5. Signing API

```ts
interface WalletSigningApi {
  signMessage(input: {
    accountId: string;
    message: string | { raw: `0x${string}` };
    requestId?: string;
    intent?: string;
  }): Promise<{ signature: `0x${string}` }>;

  signTypedData(input: {
    accountId: string;
    typedData: unknown;
    requestId?: string;
    intent?: string;
  }): Promise<{ signature: `0x${string}` }>;

  signTransaction(input: {
    accountId: string;
    chainId: number;
    tx: unknown;
    requestId?: string;
    intent?: string;
  }): Promise<{ rawTransaction: `0x${string}`; txHash: `0x${string}` }>;
}
```

## 6. Approval API

如果接 dApp 或 Agent，需要审批面板：

```ts
type ApprovalPanel = {
  id: string;
  kind: 'transaction' | 'signature';
  account: PublicAccount;
  origin?: string;
  network?: string;
  method?: string;
  contractAddress?: string;
  contractName?: string;
  args?: Array<{ name: string; value: string }>;
  message?: string;
  gasFee?: string;
  warnings?: string[];
  manualApproval: boolean;
};

type ApprovalResult = {
  approved: boolean;
  grantScope?: 'once' | 'session' | '24h';
};
```

## 7. Electron IPC 映射示例

```text
auth:isInitialized
auth:setup
auth:setupFromMnemonic
auth:unlock
auth:lock
auth:isBackedUp
auth:peekMnemonic
auth:confirmBackup

wallet:list
wallet:createHd
wallet:importPrivateKey
wallet:rename
wallet:hide
wallet:removeImported
wallet:exportPrivateKey
wallet:selected
wallet:select

signer:signMessage
signer:signTypedData
signer:signTransaction
signer:resolveApproval
```

## 8. API 安全规则

- `wallet:list` 只返回 public account。
- `auth:peekMnemonic` 仅 backup 未确认时开放。
- `wallet:exportPrivateKey` 唯一返回 plaintext private key。
- `signer:*` 不返回 private key，只返回 signature/raw tx。
- 所有 IPC 参数要做 runtime validate。
- 错误返回 code，不要把 crypto exception 原样透出。
