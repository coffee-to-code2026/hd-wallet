# BarkX Assistant Preview V1.8 — HD 钱包模块逆向资料

> 逆向来源：`BarkX Assistant Preview.app/Contents/Resources/app.asar`，已解包到 `/tmp/barkx_source/out/`。
> 重点源文件：`/tmp/barkx_source/out/main/index.js`、`/tmp/barkx_source/out/preload/index.js`、`/tmp/barkx_source/out/renderer/assets/index-CPvAfq2_.js`。

## 1. 模块边界

HD 钱包代码分三层：

### 1.1 主进程：密钥库与签名能力

文件：`/tmp/barkx_source/out/main/index.js`

| 区域 | 行号 | 职责 |
| --- | ---: | --- |
| `HDKey` | 16148-16365 | BIP32 HD key 实现：master seed、derive path、derive child、xpriv/xpub、sign/verify |
| BIP39 helpers | 16366-16569 附近 | wordlist、mnemonic normalize、PBKDF2-HMAC-SHA512 seed |
| `hdKeyToAccount` | 16570-16578 | 把 HD child private key 转为 viem local account |
| `mnemonicToAccount` | 16579-16582 | 助记词 -> seed -> HD master -> EVM account |
| `deriveKey` / `enc` / `dec` | 19203-19217 | 钱包 vault 的 KDF 与 AES-GCM 加解密 |
| `WalletVault` | 19219-19601 | vault 生命周期、账户管理、导出、签名入口 |
| `signThenBroadcast` | 19675-19688 | Wallet 页面发交易时用主进程 signer 签名并广播 |
| `makeSignerHandler` | 21650-21833 | dApp / Agent JSON-RPC 签名网关，带审批与授权 |
| `startSigner` | 21834-21852 | 给 Agent sidecar 暴露 127.0.0.1 + Bearer token signer 服务 |
| `registerIpc` | 23085-23142 | renderer 可调用的 wallet/auth IPC 接口 |

### 1.2 Preload：安全桥

文件：`/tmp/barkx_source/out/preload/index.js`

Preload 把主进程 IPC 包成 `window.barkx`：

```text
window.barkx.auth.setup(password)
window.barkx.auth.setupFromMnemonic(password, mnemonic)
window.barkx.auth.unlock(password)
window.barkx.auth.isBackedUp()
window.barkx.auth.confirmBackup()
window.barkx.auth.peekMnemonic()

window.barkx.wallet.list()
window.barkx.wallet.create()
window.barkx.wallet.import(pk)
window.barkx.wallet.remove(addr, password)
window.barkx.wallet.select(addr)
window.barkx.wallet.selected()
window.barkx.wallet.rename(addr, name)
window.barkx.wallet.exportPrivateKey(addr, password)
```

这一层不做业务逻辑，只转发 IPC。

### 1.3 Renderer：钱包 UI

文件：`/tmp/barkx_source/out/renderer/assets/index-CPvAfq2_.js`

| 组件 | 行号 | 职责 |
| --- | ---: | --- |
| `Login` | 48602-48794 | 首次创建、导入助记词、普通解锁、忘记密码 reset |
| `BackupGate` | 48803-48888 | 展示助记词并做随机 3 词 quiz，成功后 `confirmBackup` |
| `Wallet` | 51659-51924 | 账户列表、创建、导入、右键菜单、收款、发款、余额刷新 |
| `CreateConfirmModal` | 51925-51948 | 创建新 HD 地址前二次确认 |
| `ImportModal` | 51949-51971 | 导入 private key |
| `RemoveModal` | 52092-52135 | 删除 imported account，要求密码 |
| `ExportModal` | 52136-52207 | 导出 private key，先警告再要求密码，显示文本 + QR |
| App gating | 52980-53100 | 解锁后根据 `isBackedUp` 决定进入 BackupGate 还是 app |

## 2. IPC 对照表

| Renderer API | IPC channel | Main 调用 | 返回 |
| --- | --- | --- | --- |
| `auth.isInitialized()` | `auth:isInitialized` | `vault.isInitialized()` | boolean |
| `auth.setup(password)` | `auth:setup` | `vault.setup(password)` | `{ mnemonic, account }` |
| `auth.setupFromMnemonic(password, mnemonic)` | `auth:setupFromMnemonic` | `vault.setupFromMnemonic(...)` | `{ account }` |
| `auth.unlock(password)` | `auth:unlock` | `vault.unlock(password)` + loginGuard | `true` |
| `auth.isBackedUp()` | `auth:isBackedUp` | `vault.isBackedUp` | boolean |
| `auth.confirmBackup()` | `auth:confirmBackup` | `vault.confirmBackup()` | `true` |
| `auth.peekMnemonic()` | `auth:peekMnemonic` | `vault.peekMnemonicForBackup()` | mnemonic string |
| `auth.lock()` | `auth:lock` | `signOutTeardown()` | `true` |
| `auth.reset()` | `auth:reset` | `resetProfile()` | `true` |
| `wallet.list()` | `wallet:list` | `vault.listAccounts()` | public account list |
| `wallet.create()` | `wallet:create` | `vault.createAccount()` | account |
| `wallet.import(pk)` | `wallet:import` | `vault.importPrivateKey(pk)` | account |
| `wallet.remove(addr,pw)` | `wallet:remove` | `vault.removeAccount(...)` | account list |
| `wallet.select(addr)` | `wallet:select` | `vault.select(addr)` | selected account |
| `wallet.selected()` | `wallet:selected` | `vault.selected()` | selected account / null |
| `wallet.rename(addr,name)` | `wallet:rename` | `vault.rename(...)` | account list |
| `wallet.exportPrivateKey(addr,pw)` | `wallet:exportPrivateKey` | `vault.exportPrivateKey(...)` | `0x...` private key |

## 3. 存储位置

主进程：

```js
const userData = electron.app.getPath("userData");
const VAULT_PATH = node_path.join(userData, "vault.json");
const vault = new WalletVault(VAULT_PATH);
```

也就是说真实 vault 不在 app bundle 内，而是在 Electron 的用户数据目录：

```text
${electron.app.getPath("userData")}/vault.json
```

同目录还有被 profile key 加密的 settings、tokens、sessions、activity、relay-bundle 等数据。
