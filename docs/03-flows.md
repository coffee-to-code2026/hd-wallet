# BarkX Assistant Preview V1.8 — HD 钱包模块逆向资料

> 逆向来源：`BarkX Assistant Preview.app/Contents/Resources/app.asar`，已解包到 `/tmp/barkx_source/out/`。
> 重点源文件：`/tmp/barkx_source/out/main/index.js`、`/tmp/barkx_source/out/preload/index.js`、`/tmp/barkx_source/out/renderer/assets/index-CPvAfq2_.js`。

## 1. 首次创建新 HD 钱包

入口：`Login.submit()` -> `window.barkx.auth.setup(pw)` -> IPC `auth:setup` -> `WalletVault.setup(password)`

```mermaid
sequenceDiagram
  participant UI as "Renderer Login"
  participant IPC as "Preload / IPC"
  participant V as "WalletVault"
  participant FS as "vault.json"

  UI->>IPC: auth.setup(password)
  IPC->>V: setup(password)
  V->>V: random salt/profileSalt
  V->>V: dkey=scrypt(password,salt)
  V->>V: pkey=scrypt(password,profileSalt)
  V->>V: mnemonic=generateMnemonic(wordlist)
  V->>V: file={version:2,hdBackedUp:false,nextHdIndex:0,...}
  V->>V: createAccount()
  V->>V: derive m/44'/60'/0'/0/0
  V->>FS: persist encrypted vault
  V-->>UI: { mnemonic, account }
  UI->>UI: set phase=backup
```

关键点：

- `generateMnemonic(wordlist)` 默认强度是 128 bit，所以生成 12 个英文单词。
- `setup()` 会把 plaintext mnemonic 返回给 renderer，用于 BackupGate 展示。
- 落盘时 mnemonic 是 AES-GCM 加密，不明文落盘。
- `hdBackedUp=false`，用户必须做备份 quiz。

## 2. 导入助记词初始化

入口：`Login.submit()` import 模式 -> `auth.setupFromMnemonic(pw, phrase)`

流程：

```text
phrase.trim().toLowerCase().replace(/\s+/g, " ")
-> mnemonicToAccount(phrase, { addressIndex: 0 }) 验证
-> 创建 vault version=2
-> hdBackedUp=true
-> createAccount() 派生 index 0
-> 返回 { account }，不返回 mnemonic
```

差异：

- 导入时认为用户已经持有 recovery phrase，所以不走 backup gate。
- 只接受 UI 侧 `wordCount === 12` 才允许提交；主进程实际 BIP39 normalize 可支持 12/15/18/21/24，但 UI 限了 12。
- 没有 passphrase 输入，`mnemonicToSeedSync(mnemonic, passphrase="")`。

## 3. 解锁流程

入口：`auth.unlock(password)` -> `WalletVault.unlock(password)`

```mermaid
flowchart TD
  A["auth:unlock"] --> B["loginGuard.lockedForMs()"]
  B -->|"locked"| C["throw LOCKED_OUT:n"]
  B -->|"ok"| D["read vault.json"]
  D --> E["check version=2 + scryptN + profileSalt"]
  E --> F["dkey=scrypt(password,salt,scryptN)"]
  F --> G["decrypt verifier"]
  G -->|"!= barkx-wallet-ok"| H["BAD_PASSWORD + recordFailure"]
  G -->|"ok"| I["decrypt mnemonic"]
  I --> J["pkey=scrypt(password,profileSalt)"]
  J --> K["for accounts buildSigner"]
  K --> L["recordSuccess + apply RPC + select relay line"]
```

解锁后内存状态：

```ts
this.file = parsedVault
this.dkey = derived wallet key
this.pkey = derived profile key
this.mnemonic = decrypted phrase
this.signers = Map<lowercaseAddress, viemLocalAccount>
```

## 4. 备份门流程

App 解锁后：

```js
if (await window.barkx.auth.isBackedUp()) {
  enterApp();
} else {
  setBackupMnemonic(await window.barkx.auth.peekMnemonic());
  setPhase("backup");
}
```

`BackupGate`：

1. 展示完整助记词。
2. 用户点击已写下。
3. 随机抽最多 3 个词位做 quiz。
4. 全部匹配后调用 `auth.confirmBackup()`。
5. 主进程 `file.hdBackedUp = true; persist()`。

约束：

- `peekMnemonicForBackup()` 只有 `hdBackedUp=false` 时返回。
- 一旦 confirm，后续再 peek 会报 `ALREADY_BACKED_UP`。
- 如果用户中途退出或未确认，下次解锁会继续卡在 BackupGate。

## 5. 创建新 HD 地址

入口：Wallet 页面 `CreateConfirmModal` -> `wallet.create()` -> `WalletVault.createAccount()`

```text
requireUnlocked()
if !mnemonic -> NO_HD_SEED
hdIndex = file.nextHdIndex
signer = mnemonicToAccount(mnemonic, { addressIndex: hdIndex })
if address already exists -> ACCOUNT_EXISTS
name = `Account ${accounts.length + 1}`
file.nextHdIndex = hdIndex + 1
finishAdd({ name, address, type:"hd", hdIndex }, signer)
```

`finishAdd()` 做三件事：

- push 到 `file.accounts`
- 放入内存 `signers` map
- `file.selected = stored.address`
- `persist()`

## 6. 导入 private key

入口：`ImportModal` -> `wallet.import(pk)` -> `WalletVault.importPrivateKey(pk)`

```text
norm = pk startsWith 0x ? pk : `0x${pk}`
validate /^0x[0-9a-fA-F]{64}$/
signer = privateKeyToAccount(norm)
check duplicate address
name = Account N
stored = { name, address, type:"imported", key: enc(dkey, norm) }
finishAdd(stored, signer)
```

与 HD 不同：

- imported account 不依赖 mnemonic。
- 私钥直接以 AES-GCM 加密 blob 保存。
- imported account 可以删除。

## 7. 删除账户

入口：右键 imported 账户 -> `RemoveModal` -> `wallet.remove(addr,password)`

```text
requireUnlocked()
dkey = scrypt(password, file.salt, file.scryptN)
decrypt verifier; mismatch -> BAD_PASSWORD
idx = accounts.findIndex(address)
if not found -> NO_SUCH_ACCOUNT
if type === "hd" -> CANNOT_REMOVE_HD
splice imported account
signers.delete(address)
if selected was removed -> selected = first account or null
persist()
```

UI 只在 `isImported` 时显示 remove 菜单，所以普通用户看不到删除 HD 的按钮；主进程仍有强校验。

## 8. 导出 private key

入口：右键账户 -> `ExportModal` -> 警告 -> 重新输入密码 -> `wallet.exportPrivateKey(addr,password)`

```text
requireUnlocked()
fresh dkey = scrypt(password, file.salt, file.scryptN)
decrypt verifier; mismatch -> BAD_PASSWORD
find account
if hd:
  mnemonic = dec(dkey, file.mnemonic)
  account = mnemonicToAccount(mnemonic, { addressIndex: a.hdIndex })
  return toHex(account.getHdKey().privateKey)
else imported:
  return dec(dkey, a.key)
```

Renderer 展示：

- private key 明文文本
- private key QR code
- copy 按钮
- close 时清空 `pk/qr/password` state

## 9. Wallet 页面发交易

入口：`wallet:send` -> `sendNative` / `sendErc20` -> `signThenBroadcast`

核心：

```text
client = vault.humanWalletClientFor(from)
account = vault.signerFor(from)
prepared = client.prepareTransactionRequest({ account, chain, ...request })
serialized = account.signTransaction(prepared)
hash = keccak256(serialized)
client.sendRawTransaction(serialized)
```

这里的 signer 来自内存 map：

- HD：解锁时从 mnemonic + hdIndex 派生
- imported：解锁时从 encrypted private key 解密

## 10. dApp / Agent 签名

`makeSignerHandler()` 支持：

- `eth_accounts`
- `eth_requestAccounts`
- `eth_chainId`
- `eth_sendTransaction`
- `personal_sign`
- `eth_signTypedData_v4`

安全门：

- dApp / Agent 签名会弹 `wallet:prompt` 给 renderer 审批。
- `personal_sign` 登录 LLM relay 时强制人工确认。
- token transfer / native send 等高风险动作强制 prompt。
- Agent sidecar 不直接拿私钥；它拿到的是本机 signer 服务：`http://127.0.0.1:<port>` + Bearer token。

## 11. Lock / Reset

### Lock

`auth.lock()` -> `signOutTeardown()`：

```text
vault.lock()
grants.reset()
cancelApproval()
releaseSignerLocks()
invalidateRelaySession()
clear dapp session storage
```

`vault.lock()` 清理：

```js
dkey = null
pkey = null
file = null
mnemonic = null
signers.clear()
```

### Reset

`auth.reset()` -> `resetProfile()`：

- `vault.lock()`
- 删除 `vault.json`、`settings.json`
- 删除 sessions、activity、tokens
- 删除 rpc、user-rpc、autolock、memory、browser、login-guard、relay-bundle

这相当于擦除本地钱包与 profile。
