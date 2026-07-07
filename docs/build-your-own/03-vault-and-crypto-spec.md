# 03. Vault 与加密规格

## 1. Vault version

建议从一开始就设计版本：

```json
{ "version": 1 }
```

如果直接采用 BarkX 的 HD 模型，可以叫 `version: 2`：

```ts
type VaultFileV2 = {
  version: 2;
  salt: string;
  verifier: EncBlob;
  mnemonic: EncBlob;
  nextHdIndex: number;
  hdBackedUp: boolean;
  accounts: StoredAccount[];
  selected: string | null;
  kdf: KdfParams;
  profileSalt?: string;
};
```

比 BarkX 更建议把 KDF 参数结构化：

```ts
type KdfParams = {
  name: 'scrypt';
  N: number;
  r: number;
  p: number;
  dkLen: number;
};
```

## 2. 加密 blob

```ts
type EncBlob = {
  alg: 'aes-256-gcm';
  iv: string;       // hex, 12 bytes
  ct: string;       // hex
  tag: string;      // hex, 16 bytes
};
```

BarkX 原实现没有 `alg` 字段，也可以用：

```ts
{ iv, ct, tag }
```

但新项目建议带上 `alg`，方便以后迁移。

## 3. 推荐 KDF

### 3.1 BarkX 方案

```ts
scryptSync(password, salt, 32, {
  N: 131072,
  r: 8,
  p: 1,
  maxmem: 256 * 1024 * 1024,
})
```

优点：

- 参数足够重。
- Node 原生支持。
- 桌面性能可接受。

注意：

- `N=131072,r=8` 大约需要 128MiB 内存，Node 需要设置 `maxmem`。
- 移动低端机可能慢，需要压测。

### 3.2 可选 Argon2id

如果你用 Rust/Tauri、移动端或后端原生库，可以考虑 Argon2id：

```ts
memoryCost: 64MiB-256MiB
timeCost: 2-4
parallelism: 1-4
```

但 JS/Electron 生态 scrypt 更省事。

## 4. 密钥分离

推荐至少两把 key：

```text
dkey = KDF(password, walletSalt)   # 钱包密钥，保护 mnemonic/private key
pkey = KDF(password, profileSalt)  # profile 密钥，保护 settings/session/token list
```

不要用同一个 key 同时加密钱包和 profile。

## 5. Verifier

不要保存 password hash。保存一个固定明文的加密结果：

```ts
verifier = encrypt(dkey, 'wallet-ok-v1')
```

解锁时：

```ts
if (decrypt(dkey, verifier) !== 'wallet-ok-v1') throw BAD_PASSWORD
```

优点：

- 不用先解 mnemonic 判断密码。
- 逻辑简单。
- verifier 不暴露 password hash。

## 6. Vault schema

```ts
type HdAccount = {
  id: string;             // 推荐新项目增加稳定 id
  name: string;
  address: string;
  type: 'hd';
  path: string;           // 推荐保存完整 path
  hdIndex: number;        // 也保存 index，便于 UI/排序
  hidden?: boolean;
  createdAt: number;
};

type ImportedAccount = {
  id: string;
  name: string;
  address: string;
  type: 'imported';
  key: EncBlob;
  createdAt: number;
};

type VaultFileV2 = {
  version: 2;
  kdf: KdfParams;
  salt: string;
  profileSalt: string;
  verifier: EncBlob;
  mnemonic: EncBlob;
  mnemonicMeta: {
    wordCount: 12 | 15 | 18 | 21 | 24;
    backedUp: boolean;
    createdAt: number;
  };
  derivation: {
    standard: 'bip44';
    coinType: 60;
    accountIndex: 0;
    changeIndex: 0;
    nextAddressIndex: number;
  };
  accounts: Array<HdAccount | ImportedAccount>;
  selectedAccountId: string | null;
};
```

## 7. BarkX 原始简化 schema

BarkX 用的是：

```ts
type VaultFileV2 = {
  version: 2;
  salt: string;
  verifier: EncBlob;
  mnemonic: EncBlob;
  nextHdIndex: number;
  hdBackedUp: boolean;
  accounts: Array<
    | { name: string; address: string; type: 'hd'; hdIndex: number }
    | { name: string; address: string; type: 'imported'; key: EncBlob }
  >;
  selected: string | null;
  scryptN: number;
  profileSalt: string;
};
```

新项目建议在它基础上补：

- `id`
- `createdAt`
- `path`
- `hidden`
- `kdf` 结构化
- `selectedAccountId` 代替 selected address

## 8. 原子写文件

不要直接覆盖写 vault。建议：

```text
1. stringify vault
2. write vault.json.tmp
3. fsync tmp
4. rename tmp -> vault.json
5. fsync parent dir
```

至少要做到 tmp + rename，防止写一半断电导致 vault 损坏。

## 9. 备份文件

可保留最近一个备份：

```text
vault.json
vault.json.bak
```

写新 vault 前：

```text
copy vault.json -> vault.json.bak
write tmp -> rename
```

恢复策略：

- 主文件 JSON parse 失败时，尝试 `.bak`。
- `.bak` 解密成功才提示恢复。

## 10. 密码策略

服务层也要校验，不要只靠 UI：

```ts
password.length >= 8
```

可选：

- 禁止全空格。
- 显示强度，但不要过度复杂化。
- 不要强制特殊字符，用户容易忘。

## 11. Lockout

解锁失败计数：

```text
前 5 次免费
第 6 次锁 30s
第 7 次锁 60s
第 8 次锁 120s
...
最大 15min
成功后清零
```

注意：

- lockout 文件可明文。
- lockout 期间不要执行 KDF，直接拒绝，避免被暴力拖慢。
