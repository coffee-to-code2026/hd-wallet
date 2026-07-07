# BarkX Assistant Preview V1.8 — HD 钱包模块逆向资料

> 逆向来源：`BarkX Assistant Preview.app/Contents/Resources/app.asar`，已解包到 `/tmp/barkx_source/out/`。
> 重点源文件：`/tmp/barkx_source/out/main/index.js`、`/tmp/barkx_source/out/preload/index.js`、`/tmp/barkx_source/out/renderer/assets/index-CPvAfq2_.js`。

## 1. 做得好的地方

### 1.1 密钥不明文落盘

- 助记词、imported private key 都是 AES-256-GCM 加密后落盘。
- `verifier` 用固定明文 `barkx-wallet-ok` 检验 password，而不是保存 password hash。
- vault 保存 `scryptN`，方便后续调整 KDF 参数或兼容老 vault。

### 1.2 钱包 key 与 profile key 分离

同一个用户 password 派生两把 key：

- `dkey`：wallet secret，保护 mnemonic/imported key。
- `pkey`：profile data，保护 settings/session/token/activity/relay bundle。

这点可以直接借鉴：即使 profile 数据处理逻辑出 bug，也不会直接复用钱包 key。

### 1.3 备份门状态清晰

新创建钱包：

```text
hdBackedUp=false -> show mnemonic -> quiz -> confirmBackup -> hdBackedUp=true
```

导入助记词：

```text
hdBackedUp=true
```

这个设计适合产品体验：首次创建强制备份，导入老钱包不重复打断。

### 1.4 HD 账户只存 index

HD 账户落盘只保存：

```json
{ "type": "hd", "address": "0x...", "hdIndex": 0 }
```

不保存每个 HD 私钥。解锁/导出时从 mnemonic 重新派生，数据模型简单，备份也只需要助记词。

### 1.5 敏感操作重新验证密码

导出 private key 和删除 imported account 都不会只依赖“app 当前已解锁”，而是重新要求 password：

```text
fresh dkey = scrypt(inputPassword, file.salt)
verify dec(dkey, verifier)
```

这是可以直接复用的产品安全策略。

### 1.6 签名集中在主进程

Renderer 通过 IPC 发起动作，实际签名在主进程内存 signer 完成：

```text
renderer -> preload -> ipc -> WalletVault.signerFor -> viem account.sign*
```

默认不会把 private key 下发给 renderer，减少 UI/XSS 侧暴露面。

### 1.7 Agent signer 不是裸私钥

Agent sidecar 拿到的是：

```text
http://127.0.0.1:<port> + Bearer token + selected account
```

不是 private key。签名仍回到主进程，并经过 `makeSignerHandler` 的审批/授权逻辑。

## 2. 风险点 / 待改进点

### 2.1 改密码 / re-key 流程已补齐

当前已提供 `auth.changePassword({ currentPassword, newPassword })`。流程是：

```text
fresh current password verify
-> decrypt mnemonic/imported keys/activity
-> new salt/profileSalt
-> re-encrypt
-> overwrite current + backup slots
```

注意点：change password 不能只写 current，否则旧密码可能还能从 backup slot 解锁旧 vault。当前 shipped storage adapters 通过 `writeRecovered()` 覆盖 current/backup，避免这个回退风险。

### 2.2 Backend password policy 已补齐

service/core 入口强制最少 8 位，覆盖 setup、setupFromMnemonic、unlock/fresh-password verification、changePassword、reset、backup reveal、export/remove 等路径。

### 2.3 `peekMnemonic` 在未备份期间可由 renderer 调用

只要 vault 解锁且 `hdBackedUp=false`，renderer 可 `auth.peekMnemonic()`。这是备份门需要，但也意味着未确认备份期间 renderer compromise 可以拿到助记词。

可改进：

- 给 `peekMnemonic` 加一次性 token / phase guard。
- BackupGate 页面离开后主动 lock 或限制再次读取次数。

### 2.4 内存 secret 没有完整 zeroize

`vault.lock()` 只是置空引用：

```js
dkey = null
pkey = null
mnemonic = null
signers.clear()
```

Buffer 在 GC 前不保证立即擦除；mnemonic 是 JS string，无法可靠清零。`HDKey.wipePrivateData()` 存在，但并未在 signer 生命周期中系统调用。

### 2.5 私钥导出到 renderer

`exportPrivateKey` 明确返回 plaintext private key 到 renderer，然后展示文本和 QR。产品上合理，但这是最大暴露点。建议：

- 不进入日志/埋点/错误上报。
- modal close 时清 state 已做，但还可避免 QR 长时间缓存。
- 可增加剪贴板自动清理提示或倒计时隐藏。

### 2.6 imported account 删除不可恢复

删除 imported account 会直接删掉唯一加密副本。如果用户没另外备份私钥，就丢失。UI 有 warning，主进程也强制 password；生产可增加输入地址后几位确认。

### 2.7 HD 账户不能删除，但没有“隐藏账户”

源码禁止删除 HD account：`CANNOT_REMOVE_HD`。这是为了避免派生序列出现洞。但用户体验上可能需要 hide/archive：

```ts
{ type:"hd", hdIndex: 5, hidden: true }
```

这样既不破坏派生，又能隐藏不想看的账户。

### 2.8 助记词导入 UI 限死 12 词

主进程 BIP39 normalize 支持 12/15/18/21/24，但 UI `phraseOk` 只允许 12。若要兼容更多钱包，需要放开：

```ts
[12, 15, 18, 21, 24].includes(wordCount)
```

### 2.9 没有 OS Keychain / Secure Enclave

当前完全基于用户 password + 本地 JSON 加密。对桌面 app 来说可用，但如果要更强防护，可结合：

- macOS Keychain 保存 wrapping key
- Secure Enclave / Touch ID 解锁 session key
- 自动锁定后清 signer server

## 3. 可以直接借鉴的设计

### 3.1 Vault schema 版本化

```json
{ "version": 2, "scryptN": 131072, "profileSalt": "..." }
```

借鉴点：每次改密钥存储格式都 bump version，解锁入口只接受明确支持的版本，避免“半兼容”。

### 3.2 `verifier` 快速校验密码

不要解出 mnemonic 来判断密码是否正确，先解 verifier：

```text
dec(dkey, verifier) === "barkx-wallet-ok"
```

逻辑清楚，错误处理简单。

### 3.3 独立 profile key

即使都来自同一个 password，也建议分 salt 派生：

```text
dkey = scrypt(password, walletSalt)
pkey = scrypt(password, profileSalt)
```

适合以后把 profile 数据迁移、清理、同步，而不动 wallet secret。

### 3.4 主进程 signer map

解锁时构建：

```ts
Map<lowercaseAddress, LocalAccount>
```

业务侧只用 `signerFor(address)`。这比在各业务函数里重复解密/派生更安全、更容易审计。

### 3.5 PublicAccount 裁剪

list 接口只返回：

```ts
{ name, address, type }
```

不返回 `hdIndex`、encrypted blob、key path 等内部字段。这个 API 边界很好。

### 3.6 创建 HD 账户时保存 `nextHdIndex`

```text
nextHdIndex -> derive -> persist nextHdIndex+1
```

比每次扫描 accounts 找最大 index 更直接，但要注意 persist 失败时的一致性。当前代码先改内存，再 `persist()`；如果写失败，内存和磁盘可能短暂不一致，实际 app 重启会回滚到磁盘。

### 3.7 敏感动作 fresh password

导出和删除都用 fresh password，而不是 session unlock 状态。这是钱包产品里非常值得直接复用的交互规则。

当前服务层把这些 fresh password 入口统一纳入 lockout：

- `unlock`
- `peekMnemonicForBackup`
- `resetDevice`
- `changePassword`
- `exportPrivateKey`
- `removeImportedAccount`

因此重复输错敏感动作密码不会无限触发 KDF，也不会绕过 unlock 的尝试限制。

### 3.8 Backup reveal token 决策

当前不额外实现一次性 backup reveal token。原因：

1. `peekMnemonicForBackup({ password })` 已经提供 fresh password step-up。
2. 一次性 token 会引入额外生命周期、过期、重放、内存残留和跨 host 调用语义。
3. 默认 Vue UI 可以在首次 `setup()` 返回 mnemonic 时直接展示；后续重新 reveal 再要求 fresh password，安全边界足够清晰。

如果后续宿主项目确实需要更顺滑的 reveal session，可以在 service 层增加短 TTL、单用途、只读 reveal token，但 token 仍应由 fresh password 换取，不能替代 fresh password。

### 3.9 本地 signer service + Bearer token

Agent 需要签名能力时，不传 private key，而传：

```text
{ url, token, account }
```

请求进入主进程 signer handler，再统一审批。这种方式适合 LLM agent / 自动化工具集成钱包。

## 4. 如果要自己实现一版，建议模块拆法

```text
wallet/
  crypto.ts        # deriveKey, enc, dec, EncBlob
  hd.ts            # mnemonicToAccount, path constants
  vault.ts         # WalletVault, schema, migration
  ipc.ts           # auth/wallet IPC handlers
  signer.ts        # dApp/Agent signer handler
  ui/
    Login.tsx
    BackupGate.tsx
    Wallet.tsx
    ExportModal.tsx
```

关键接口：

```ts
interface WalletVault {
  setup(password): { mnemonic, account }
  setupFromMnemonic(password, mnemonic): { account }
  unlock(password): void
  changePassword(currentPassword, newPassword): void
  lock(): void
  createAccount(): PublicAccount
  importPrivateKey(pk): PublicAccount
  exportPrivateKey(address, password): string
  removeAccount(address, password): void
  listAccounts(): PublicAccount[]
  signerFor(address): LocalAccount
}
```

## 5. 推荐补齐项

如果后续你要基于这个方案做自己的钱包，我建议优先加：

1. 系统剪贴板真实自动清理。
2. pending approval 在 lock / auto-lock / reset 时的跨宿主统一取消语义。
3. CSP / Electron / Tauri host hardening 示例。
4. 更完整的 threat model 与第三方审计材料。
5. 私钥/助记词 reveal 的 anti-screenshot 或平台级 protected surface。
6. MFA/passkey step-up、cloud backup、MPC、AA/session key 等高级产品能力。
