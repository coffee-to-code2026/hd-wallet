# HD Wallet Service Kit — 已对齐需求

## 1. 当前结论

本项目不是做一个独立钱包 App，而是做一套可嵌入、可复用的 **EVM HD Wallet 服务模块**。

目标形态：

```text
HD Wallet Service Kit
= wallet-core
+ wallet-service
+ wallet-vue
+ host adapters
+ demo playground
```

它需要同时满足两种使用方式：

1. **自带插件式 UI**：在宿主项目里直接挂载钱包创建、解锁、备份、账户管理等 Vue 组件。
2. **Headless service**：宿主项目可以不用默认 UI，只通过服务 API 调用钱包能力，自定义自己的交互。

核心原则：宿主项目与 UI 不直接接触助记词、私钥或 signer 内部状态；敏感能力集中在 wallet service。

## 2. 技术栈

已确认：

- Build/app：Vite
- UI：Vue 3
- Language：TypeScript
- EVM account / signer：`viem`
- 测试：Vitest

推荐包结构：

```text
hd-wallet/
├─ packages/
│  ├─ shared/              # types、error codes、schema、runtime validation
│  ├─ wallet-core/         # crypto、HD、vault、account model，不依赖 Vue
│  ├─ wallet-service/      # runtime state、auth/account API、lockout、auto-lock
│  └─ wallet-vue/          # Vue components、composables、install plugin
├─ apps/
│  └─ demo/                # Vite Vue demo / playground
├─ docs/
└─ tests/
```

## 3. 信任边界

```mermaid
flowchart LR
  Host["Host Project"] --> UI["wallet-vue UI / composables"]
  UI --> Service["wallet-service API"]
  Host --> Service
  Service --> Core["wallet-core"]
  Core --> Vault["Encrypted Vault"]
  Core --> Signer["In-memory EVM Signers"]
```

边界规则：

- `wallet-vue` 只负责交互，不实现 crypto。
- `wallet-service` 是统一入口，负责 runtime state、错误映射、锁定、备份状态和 API 编排。
- `wallet-core` 负责 HD、vault、加密、账户模型，不依赖 UI。
- secret 默认不返回给宿主或 UI；只有明确的 `exportPrivateKey` 会返回明文 private key。
- 浏览器内嵌模式下，边界是模块/API 边界；如果需要更强隔离，后续可接 Electron/Tauri/native service adapter。

## 4. MVP 范围

P0 已确认做：

- 创建钱包
- 导入助记词
- 解锁 / 锁定 / reset
- 修改密码 / re-encrypt vault
- BackupGate
- 创建 HD account
- 导入 private key
- rename account
- hide account
- 导出 private key
- 删除 imported account
- encrypted vault
- signMessage / signTypedData / signTransaction
- 余额读取
- native transfer
- ERC20 balance / transfer
- HD account discovery / recovery
- watch-only account
- minimal EIP-1193-style provider request API
- read-only provider RPC passthrough via configured chain client
- configured multi-chain registry and provider chain switching
- runtime chain addition via host-provided chain client factory
- transaction approval risk analysis for common transfer/approval selectors
- host-provided ABI/simulation transaction risk analyzer
- vault migration path for current and legacy-shaped v2 schema
- hardware account metadata with injected signer adapter
- agent account metadata with injected signer adapter
- encrypted transaction/signing activity index
- host-provided Keychain / biometric secure unlock adapter
- 核心单测

P0 暂缓：

- 非 EVM 多链
- 内置硬件设备 SDK / transport
- 云备份 / 多设备同步

签名、基础转账、ERC20 transfer、HD discovery、watch-only、最小 EIP-1193-style provider、只读 provider RPC passthrough、配置式多链 registry/provider chain switching、runtime chain addition、常见交易风险解析、host-provided ABI/simulation risk analyzer、vault migration framework、硬件账户 metadata + injected signer adapter、agent account metadata + injected signer adapter、加密 activity history、host-provided Keychain/biometric secure unlock adapter 已在当前 service/core 中实现。非 EVM 多链、内置硬件设备 SDK/transport 仍不在当前底层范围内。

当前 demo / 默认产品体验的链与资产边界：

- 初始内置链只展示 Ethereum 与 BSC Testnet。
- 其余 EVM 链由宿主/用户自定义添加，并在宿主配置层提供新增、查看、编辑、删除、选择能力。
- ERC20 token list 同样属于宿主/用户配置层，按链提供新增、查看、编辑、删除、余额读取和 transfer。
- chain config 与 token metadata 不写入 encrypted vault；vault 继续只保存敏感账户/密钥状态与必要的账户 profile 数据。

## 5. EVM 与 HD 账户模型

MVP 只做 EVM。

默认派生：

```text
BIP39 mnemonic
-> BIP32/BIP44
-> m/44'/60'/0'/0/<addressIndex>
```

账户类型：

| 类型 | MVP | 来源 | 落盘内容 | 可删除 | 可隐藏 | 可导出私钥 |
| --- | --- | --- | --- | --- | --- | --- |
| `hd` | 是 | mnemonic 派生 | `hdIndex` + `path` | 否 | 是 | 是 |
| `imported` | 是 | 用户导入 private key | AES-GCM encrypted private key | 是 | 是 | 是 |
| `watch` | 是 | address only | address | 是 | 是 | 否 |
| `hardware` | 是 | host-provided hardware signer | address + device/path/xpub metadata | 是 | 是 | 否 |
| `agent` | 是 | host-provided agent signer | address + agent/policy metadata | 是 | 是 | 否 |

HD account 不做物理删除，只做 `hidden: true`，避免恢复助记词后账户重新出现造成困惑。

## 6. Vault schema 决策

采用增强版 schema，不照搬 BarkX 简化版。

关键字段：

```ts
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

增强点：

- account 使用稳定 `id`。
- HD account 同时保存 `hdIndex` 与完整 `path`。
- account 支持 `hidden`。
- account 保存 `createdAt`。
- `kdf` 结构化保存。
- 用 `selectedAccountId`，不使用 selected address。
- 用 `mnemonicMeta.backedUp` 管理备份门状态。
- 用 `derivation.nextAddressIndex` 管理下一个 HD 地址。

## 7. 安全基线

已确认 P0 必须包含：

- password 服务层强制最少 8 位。
- 修改密码必须 fresh password，并重新加密 current/backup vault slots，避免旧密码通过 backup 解锁。
- wallet secret 不明文落盘。
- KDF 使用 scrypt。
- secret 加密使用 AES-256-GCM。
- AES-GCM 每次加密使用随机 12-byte IV。
- wallet key 与 profile key 分离：

```text
dkey = KDF(password, walletSalt)
pkey = KDF(password, profileSalt)
```

- `verifier = encrypt(dkey, "wallet-ok-v1")`，不保存 password hash。
- vault 写入使用 tmp + rename 原子写策略；支持 `.bak` 恢复。
- unlock 失败有 lockout。
- auto lock。
- export private key 必须 fresh password。
- remove imported account 必须 fresh password。
- list account API 不返回 secret 字段。
- runtime validation。
- crypto exception 不直接透出，统一映射为稳定 error code。
- 敏感字段禁止进入日志、埋点、错误上报。

## 8. Storage / Crypto adapter 约定

因为项目定位是可嵌入服务，不绑定独立桌面 App，P0 需要把平台能力做成 adapter：

```ts
interface VaultStorageAdapter {
  exists(): Promise<boolean>;
  read(): Promise<string | null>;
  writeAtomic(data: string): Promise<void>;
  readBackup?(): Promise<string | null>;
  writeRecovered?(data: string): Promise<void>;
  remove(): Promise<void>;
}

interface WalletCryptoAdapter {
  randomBytes(length: number): Uint8Array;
  deriveKey(password: string, salt: Uint8Array, params: KdfParams): Promise<Uint8Array>;
  encrypt(key: Uint8Array, plaintext: string): Promise<EncBlob>;
  decrypt(key: Uint8Array, blob: EncBlob): Promise<string>;
}
```

P0 默认提供：

- `MemoryStorageAdapter`：单测使用。
- `IndexedDbStorageAdapter`：demo 默认使用，基于 IndexedDB current/bak slot。
- `BrowserStorageAdapter`：localStorage fallback，仅用于轻量宿主或临时 demo。
- `WebCryptoWalletCryptoAdapter`：浏览器 / Node 现代运行时使用；scrypt 可由纯 TS 实现补齐，AES-GCM 用 WebCrypto。

后续可追加：

- `FileStorageAdapter`：Electron/Tauri/Node 宿主使用。
- `KeychainWrappingAdapter`：macOS Keychain / Windows Credential Manager / mobile secure storage。

## 9. P0 API 草案

### 9.1 Auth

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

### 9.2 Accounts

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

## 10. P0 验收标准

必须满足：

- 新用户可以创建钱包并看到 12 词助记词。
- 创建后 vault 不包含明文助记词。
- 备份 quiz 未通过不能进入 wallet UI。
- 中途退出后再次解锁仍进入 BackupGate。
- confirm backup 后不能再次 peek mnemonic。
- 可以用 12/15/18/21/24 词恢复钱包。
- 恢复后 index 0 地址与原钱包一致。
- 可以创建多个 HD account。
- HD path 正确：`m/44'/60'/0'/0/<index>`。
- 可以导入 private key。
- 重复地址不能导入。
- imported account 可以删除。
- HD account 不能删除，只能隐藏。
- 错密码不能解锁。
- 连续错密码触发 lockout。
- 导出私钥必须重新输密码。
- 删除 imported 必须重新输密码。
- 修改密码必须重新输当前密码。
- lock 后服务层清空 runtime signer/secret state。
- UI account list 不包含 secret 字段。
- reset 后本地 vault 与 runtime state 清空。

## 11. 当前开放但不阻塞 P0 的问题

这些不影响先做 P0，但后续需要单独决策：

1. 是否需要继续扩展 dApp provider / EIP-1193 RPC 层。
2. 是否需要 Electron/Tauri file storage adapter 作为首个真实接入目标。
3. 是否需要在 demo 里模拟 host project 的 plugin install 流程。
4. 是否需要提供 UI 主题变量和无样式 headless composables。
5. BIP39 passphrase 已在 service/core 支持；UI 是否强调需要单独设计。
