# 02. 推荐架构

## 1. 信任边界

```mermaid
flowchart LR
  UI["UI / Renderer\n不可信或低信任"] --> Bridge["Bridge / IPC\n窄接口"]
  Bridge --> Service["Wallet Service\n可信服务层"]
  Service --> Vault["Encrypted Vault\n本地文件/安全存储"]
  Service --> Signer["In-memory Signers\n解锁后短期存在"]
  Signer --> Chain["RPC / Chain"]
```

核心原则：

- UI 只拿 public account、余额、交易结果。
- 助记词只在创建/备份阶段短暂给 UI。
- 私钥只在用户主动导出时给 UI。
- 签名能力集中在 Wallet Service，不散落在各 UI 组件。

## 2. 模块拆分

### 2.1 `wallet-core/crypto`

职责：

- `deriveKey(password, salt, params)`
- `encrypt(key, plaintext)`
- `decrypt(key, encBlob)`
- `verifyPassword(password, vault)`

不应该依赖 UI、Electron、链 SDK。

### 2.2 `wallet-core/hd`

职责：

- 生成 BIP39 mnemonic。
- 校验 mnemonic。
- mnemonic -> seed。
- seed -> EVM account。
- 默认 path 管理。

建议依赖：

- `@scure/bip39`
- `@scure/bip32`
- `@noble/secp256k1`
- 或直接用 `viem/accounts` 的 `mnemonicToAccount` / `privateKeyToAccount`

### 2.3 `wallet-core/vault`

职责：

- setup
- setupFromMnemonic
- unlock
- lock
- createAccount
- importPrivateKey
- exportPrivateKey
- removeAccount
- select/rename/hide
- persist

这是最核心模块。

### 2.4 `wallet-core/signer`

职责：

- `signerFor(address)`
- `signMessage`
- `signTypedData`
- `signTransaction`
- dApp / Agent 审批网关

不要让外部模块直接拿 `dkey` 或 mnemonic。

### 2.5 `wallet-bridge`

桌面端可以是：

- Electron `ipcMain.handle` / `contextBridge`
- Tauri command
- 本地 HTTP service
- 移动端 native bridge

目标是把服务层能力变成窄 API。

### 2.6 `wallet-ui`

职责：

- Login
- Create/Import wallet
- BackupGate
- Wallet account list
- Import private key modal
- Export private key modal
- Remove account modal
- Settings / Auto-lock

UI 不做 crypto 逻辑。

## 3. 运行时状态

```ts
type WalletRuntimeState = {
  file: VaultFileV2 | null;
  dkey: Uint8Array | null;
  pkey: Uint8Array | null;
  mnemonic: string | null;
  signers: Map<string, LocalAccount>;
};
```

锁定时：

```ts
file = null
dkey = null
pkey = null
mnemonic = null
signers.clear()
```

## 4. 文件存储建议

桌面：

```text
userData/
├─ vault.json              # 钱包 vault
├─ settings.json           # profile encrypted
├─ sessions/               # 可选，profile encrypted
├─ tokens/                 # 可选，profile encrypted
├─ login-guard.json        # 可明文，记录失败次数
└─ logs/                   # 不得包含 mnemonic/private key
```

移动：

- iOS Keychain / Secure Enclave 可保存 wrapping key。
- Android Keystore 可保存 wrapping key。
- vault body 仍可用 AES-GCM 文件。

## 5. 数据流

### 5.1 解锁

```text
password
-> derive dkey
-> decrypt verifier
-> decrypt mnemonic/imported keys
-> build signer map
-> derive pkey
-> wallet unlocked
```

### 5.2 签名

```text
request(address, method, payload)
-> validate address exists
-> optional approval panel
-> signerFor(address)
-> sign
-> return signature/txHash
```

### 5.3 导出私钥

```text
address + fresh password
-> derive fresh dkey
-> verify verifier
-> if hd derive private key from mnemonic
-> if imported decrypt private key
-> return plaintext only to export UI
```
