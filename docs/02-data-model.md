# BarkX Assistant Preview V1.8 — HD 钱包模块逆向资料

> 逆向来源：`BarkX Assistant Preview.app/Contents/Resources/app.asar`，已解包到 `/tmp/barkx_source/out/`。
> 重点源文件：`/tmp/barkx_source/out/main/index.js`、`/tmp/barkx_source/out/preload/index.js`、`/tmp/barkx_source/out/renderer/assets/index-CPvAfq2_.js`。

## 1. Vault JSON 结构

首次创建或导入后落盘到：

```text
${electron.app.getPath("userData")}/vault.json
```

源码中的 `this.file` 结构可重构为：

```ts
type EncBlob = {
  iv: string;   // 12-byte random IV, hex
  ct: string;   // AES-GCM ciphertext, hex
  tag: string;  // AES-GCM auth tag, hex
};

type HdAccount = {
  name: string;       // Account 1, Account 2...
  address: string;    // EVM address
  type: "hd";
  hdIndex: number;    // addressIndex for m/44'/60'/0'/0/<hdIndex>
};

type ImportedAccount = {
  name: string;
  address: string;
  type: "imported";
  key: EncBlob;       // encrypted 0x-prefixed private key
};

type VaultFileV2 = {
  version: 2;
  salt: string;          // 16 random bytes, hex, for dkey
  verifier: EncBlob;     // enc(dkey, "barkx-wallet-ok")
  mnemonic: EncBlob;     // enc(dkey, BIP39 phrase)
  nextHdIndex: number;   // next addressIndex to derive
  hdBackedUp: boolean;   // backup gate state
  accounts: Array<HdAccount | ImportedAccount>;
  selected: string | null;
  scryptN: 131072;
  profileSalt: string;   // 16 random bytes, hex, for pkey
};
```

典型落盘形态：

```json
{
  "version": 2,
  "salt": "<16-byte hex>",
  "verifier": { "iv": "...", "ct": "...", "tag": "..." },
  "mnemonic": { "iv": "...", "ct": "...", "tag": "..." },
  "nextHdIndex": 1,
  "hdBackedUp": false,
  "accounts": [
    {
      "name": "Account 1",
      "address": "0x...",
      "type": "hd",
      "hdIndex": 0
    }
  ],
  "selected": "0x...",
  "scryptN": 131072,
  "profileSalt": "<16-byte hex>"
}
```

## 2. 加密模型

### 2.1 Wallet key：`dkey`

源码：`deriveKey(password, salt, N = SCRYPT_N)`

```js
scryptSync(password, salt, 32, {
  N: 131072,
  r: 8,
  p: 1,
  maxmem: 256 * 1024 * 1024
})
```

用途：

- 加密 `mnemonic`
- 加密 imported private key
- 加密 `verifier`
- 解锁时重建所有 signer

### 2.2 Profile key：`pkey`

同一个 password，但用独立 `profileSalt` 派生：

```js
this.pkey = deriveKey(password, profileSalt)
```

用途：

- settings
- relay bundle
- tokens
- sessions/activity 等非钱包 profile 数据

这个设计把钱包密钥材料和普通 profile 数据做了 key separation。

### 2.3 AES-GCM blob

源码 `enc()`：

```js
iv = randomBytes(12)
cipher = createCipheriv("aes-256-gcm", key, iv)
ct = cipher.update(plaintext, "utf8") + cipher.final()
tag = cipher.getAuthTag()
```

输出：

```json
{ "iv": "hex", "ct": "hex", "tag": "hex" }
```

解密失败统一会表现为 password mismatch / bad data。

## 3. HD 派生模型

源码：`hdKeyToAccount(hdKey_, opts)`

默认路径：

```text
m/44'/60'/${accountIndex}'/${changeIndex}/${addressIndex}
```

默认参数：

```ts
accountIndex = 0
changeIndex = 0
addressIndex = hdIndex
```

所以本 app 实际用：

```text
m/44'/60'/0'/0/0
m/44'/60'/0'/0/1
m/44'/60'/0'/0/2
...
```

`createAccount()` 每次用 `file.nextHdIndex` 派生，再 `nextHdIndex++`。

## 4. Public account 返回结构

`listAccounts()` 和 `finishAdd()` 返回给 renderer 的对象会裁剪敏感字段：

```ts
type PublicAccount = {
  name: string;
  address: string;
  type: "hd" | "imported";
};
```

不会把 `hdIndex`、encrypted private key、mnemonic 返回给普通 wallet list。

## 5. 错误码 / 错误文本

| 错误 | 来源 | 含义 |
| --- | --- | --- |
| `VAULT_EXISTS` | IPC setup 前置检查 | 已有 vault，不能再次 setup |
| `vault already initialized` | `WalletVault.setup*` | 已初始化或 setup reentrancy |
| `INVALID_MNEMONIC` | `setupFromMnemonic` | 助记词无效或派生失败 |
| `UNSUPPORTED_VAULT` | `unlock` | 非 `version=2` 或缺少 `scryptN/profileSalt` |
| `BAD_PASSWORD` | `unlock` / export / remove | password 派生 key 不能解密 verifier |
| `LOCKED_OUT:<seconds>` | `auth:unlock` | 连续错密码后登录保护 |
| `LOCKED` | `requireUnlocked` / signer | vault 未解锁或 signer 不存在 |
| `ALREADY_BACKED_UP` | `peekMnemonicForBackup` | 已确认备份后不能再看助记词 |
| `NO_HD_SEED` | HD 派生相关 | 内存中没有 mnemonic 或 vault 没有 mnemonic |
| `ACCOUNT_EXISTS` | create/import | 派生/导入地址已存在 |
| `INVALID_PRIVATE_KEY` | import | 私钥不是 64 hex |
| `CANNOT_REMOVE_HD` | remove | HD 账户禁止删除 |
| `NO_SUCH_ACCOUNT` | select/remove/export/rename | 地址不在账户列表 |
| `EMPTY_NAME` | rename | 空名称 |
| `NO_SELECTED_ACCOUNT` | selectedAddress | 未选择账户 |
| `BAD_ADDRESS` | signerFor | 地址格式错误 |
| `NO_PRIVATE_KEY` | export HD | HD child 没拿到 private key |

## 6. Login guard 数据

`auth:unlock` 额外有本地登录保护：

- 文件：`${userData}/login-guard.json`
- 免费尝试：5 次
- 第 6 次开始指数退避锁定：30s、60s、120s...
- 最大锁定：15 分钟
- 成功解锁清零

这层只保护普通 unlock，不保护已解锁后的 export/remove，因为后者自己重新校验 password，但没有 lockout 计数。
