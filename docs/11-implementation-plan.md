# HD Wallet Service Kit — 实现计划

## 1. 实现目标

基于已对齐需求，先交付一套可测试、可嵌入、可演示的 P0：

```text
shared types/schema/errors
+ wallet-core
+ wallet-service
+ wallet-vue
+ Vite Vue demo
+ core tests
```

优先级：

1. 先把数据模型、加密、vault 生命周期做对。
2. 再做账户管理。
3. 再做服务 API。
4. 最后做 Vue UI 与 demo。

## 2. 建议仓库结构

```text
hd-wallet/
├─ package.json
├─ tsconfig.base.json
├─ vitest.config.ts
├─ packages/
│  ├─ shared/
│  │  ├─ package.json
│  │  └─ src/
│  │     ├─ errors.ts
│  │     ├─ types.ts
│  │     ├─ schema.ts
│  │     └─ index.ts
│  ├─ wallet-core/
│  │  ├─ package.json
│  │  └─ src/
│  │     ├─ crypto/
│  │     │  ├─ types.ts
│  │     │  ├─ webcrypto.ts
│  │     │  └─ scrypt.ts
│  │     ├─ hd.ts
│  │     ├─ vault.ts
│  │     ├─ account.ts
│  │     ├─ storage.ts
│  │     └─ index.ts
│  ├─ wallet-service/
│  │  ├─ package.json
│  │  └─ src/
│  │     ├─ createWalletService.ts
│  │     ├─ loginGuard.ts
│  │     ├─ autoLock.ts
│  │     ├─ adapters/
│  │     │  ├─ memoryStorage.ts
│  │     │  └─ browserStorage.ts
│  │     └─ index.ts
│  └─ wallet-vue/
│     ├─ package.json
│     └─ src/
│        ├─ plugin.ts
│        ├─ composables/
│        │  └─ useWallet.ts
│        ├─ components/
│        │  ├─ WalletLogin.vue
│        │  ├─ BackupGate.vue
│        │  ├─ WalletAccountList.vue
│        │  ├─ ImportPrivateKeyModal.vue
│        │  ├─ ExportPrivateKeyModal.vue
│        │  └─ RemoveImportedModal.vue
│        └─ index.ts
├─ apps/
│  └─ demo/
│     ├─ package.json
│     ├─ vite.config.ts
│     └─ src/
│        ├─ App.vue
│        └─ main.ts
└─ docs/
```

## 3. Phase 0：仓库脚手架

任务：

- 初始化 root `package.json`。
- 使用 yarn workspaces。
- 配置 TypeScript project references 或统一 `tsconfig.base.json`。
- 配置 Vitest。
- 配置 Vite Vue demo。
- 增加 `.gitignore`，包含 `.codebase-memory/`。

建议依赖：

```text
vue
vite
typescript
vitest
viem
@vitejs/plugin-vue
@scure/bip39
@scure/bip32
@noble/hashes
zod
nanoid
```

验收：

- `yarn install` 成功。
- `yarn test` 能跑空测试。
- `yarn workspace @hd-wallet/demo dev` 能启动 demo。

## 4. Phase 1：shared types / errors / schema

任务：

- 定义 `WalletErrorCode`。
- 定义 `WalletError` class / factory。
- 定义 public types：
  - `PublicAccount`
  - `SetupResult`
  - `SetupFromMnemonicResult`
  - `EncBlob`
  - `VaultFileV2`
  - `KdfParams`
- 用 `zod` 或手写 validator 实现 runtime validation。
- 同步 `docs/build-your-own/schemas/vault-v2.schema.json` 的核心字段。

重点错误码：

```ts
type WalletErrorCode =
  | 'VAULT_EXISTS'
  | 'VAULT_NOT_INITIALIZED'
  | 'UNSUPPORTED_VAULT'
  | 'BAD_PASSWORD'
  | 'LOCKED_OUT'
  | 'LOCKED'
  | 'INVALID_PASSWORD'
  | 'INVALID_MNEMONIC'
  | 'INVALID_PRIVATE_KEY'
  | 'ACCOUNT_EXISTS'
  | 'NO_SUCH_ACCOUNT'
  | 'NO_SELECTED_ACCOUNT'
  | 'NO_HD_SEED'
  | 'ALREADY_BACKED_UP'
  | 'CANNOT_REMOVE_HD'
  | 'NO_PRIVATE_KEY'
  | 'BAD_ADDRESS';
```

验收：

- schema 能验证合法 vault。
- schema 拒绝缺少 `kdf`、`mnemonicMeta`、`derivation` 的 vault。
- public account 类型不含 secret 字段。

## 5. Phase 2：wallet-core crypto / HD / vault

### 5.1 Crypto

任务：

- 实现 `WalletCryptoAdapter`。
- 实现随机 16-byte salt。
- 实现随机 12-byte AES-GCM IV。
- 实现 scrypt 派生 32-byte key。
- 实现 AES-GCM encrypt/decrypt。
- 实现 `verifyPassword`。

默认参数：

```ts
const DEFAULT_KDF = {
  name: 'scrypt',
  N: 131072,
  r: 8,
  p: 1,
  dkLen: 32,
} as const;
```

验收：

- 同 password + salt 输出稳定。
- 不同 salt 输出不同 key。
- encrypt/decrypt 往返成功。
- 错 key、篡改 `ct`、篡改 `tag` 均失败。
- IV 每次不同。

### 5.2 HD

任务：

- 实现 mnemonic 生成。
- 实现 mnemonic normalize。
- 实现 mnemonic validate。
- 支持导入 12/15/18/21/24 词。
- 实现 EVM address derivation。
- 固定默认 path：`m/44'/60'/0'/0/<index>`。

验收：

- 固定 mnemonic + index 0 地址稳定。
- index 0/1/2 地址不同。
- path 与预期一致。
- invalid mnemonic 抛 `INVALID_MNEMONIC`。

### 5.3 Vault

任务：

- 实现 `WalletVault`：
  - `setup`
  - `setupFromMnemonic`
  - `unlock`
  - `lock`
  - `changePassword`
  - `confirmBackup`
  - `peekMnemonicForBackup`
  - `createHdAccount`
  - `importPrivateKey`
  - `renameAccount`
  - `hideAccount`
  - `removeImportedAccount`
  - `exportPrivateKey`
  - `listAccounts`
  - `selectedAccount`
  - `selectAccount`
- 实现 `VaultStorageAdapter`。
- 实现 tmp + rename 语义；浏览器 adapter 用“写新值成功后替换当前值”的等价语义。
- 实现 `.bak` 恢复接口；memory/browser adapter 可以先模拟 backup slot。

验收：

- setup 返回 mnemonic 和 account。
- 落盘 vault 不含明文 mnemonic/private key。
- 初始 `mnemonicMeta.backedUp=false`。
- setupFromMnemonic 后 `backedUp=true`。
- unlock 正确密码成功、错密码失败。
- lock 后 runtime secret state 清空。
- create HD account 使用 `derivation.nextAddressIndex`。
- import private key 加密落盘。
- export/remove 都要求 fresh password。
- changePassword 要求 fresh password，并覆盖 current/backup slots，避免旧密码从 backup 解锁。

## 6. Phase 3：wallet-service

任务：

- 实现 `createWalletService(options)`。
- 注入：
  - storage adapter
  - crypto adapter
  - clock/random 可测试依赖
  - optional chain config
- 实现 auth API。
- 实现 account API。
- 实现 lockout：

```text
前 5 次免费
第 6 次 30s
第 7 次 60s
第 8 次 120s
最大 15min
成功解锁清零
```

- 实现 auto lock timer。
- 统一捕获并映射 crypto/internal error 为 `WalletError`。

验收：

- locked 状态下 account API 返回 `LOCKED`。
- lockout 期间不执行 KDF。
- 成功 unlock 清零 lockout。
- reset 清空 vault、backup、runtime state。
- 服务 API 不泄漏内部异常 stack。

## 7. Phase 4：wallet-vue

组件任务：

- `WalletLogin.vue`
  - create/import/unlock 三种状态。
  - password + confirm password。
  - mnemonic import textarea。
  - 服务层错误码转用户文案。
- `BackupGate.vue`
  - 展示助记词。
  - 随机 2-3 词 quiz。
  - confirm 后进入 wallet。
- `WalletAccountList.vue`
  - list accounts。
  - select account。
  - create HD account。
  - import private key。
  - rename/hide/export/remove 操作入口。
- `ImportPrivateKeyModal.vue`
- `ExportPrivateKeyModal.vue`
  - Warning -> fresh password -> reveal。
  - close 时清空 private key state。
- `RemoveImportedModal.vue`
  - fresh password。
  - 删除风险提示。

Composables：

- `useWallet()`
- `useWalletAccounts()`
- `useWalletAuth()`

Plugin：

```ts
app.use(createHdWalletPlugin({ service }));
```

验收：

- demo 能完整跑创建、备份、解锁、账户管理流程。
- UI 不展示 secret，除 export modal reveal 阶段。
- export modal 关闭后不残留 private key state。

## 8. Phase 5：demo playground

任务：

- 创建 Vite Vue demo。
- 使用 `IndexedDbStorageAdapter`，`BrowserStorageAdapter` 仅保留为轻量 fallback。
- 展示：
  - 初始化流程
  - BackupGate
  - account list
  - import/export/remove modal
  - reset dev button
- 提供一块 debug panel，只展示 public state，不展示 secret。

验收：

- 刷新页面后 vault 仍可解锁。
- reset 后回到首次创建状态。
- hidden account 默认不展示，include hidden 时可展示。

## 9. Phase 6：测试计划落地

优先测试顺序：

1. crypto 单测。
2. HD 单测。
3. vault 单测。
4. service lockout/auto-lock 单测。
5. Vue 组件最小 smoke。
6. demo 手工验收。

建议命令：

```text
yarn test
yarn test --run packages/wallet-core
yarn test --run packages/wallet-service
yarn workspace @hd-wallet/demo build
```

P0 最小通过标准：

- 核心单测覆盖 setup/unlock/create/import/export/remove。
- 破坏 vault 的关键用例有覆盖：
  - bad password
  - corrupted tag
  - unsupported version
  - duplicate address
  - selected account missing fallback
  - nextAddressIndex 小于已有最大 hdIndex 的 repair 或拒绝策略

## 10. 第一轮实现切片

建议第一轮不要直接做 UI，先做可验证核心：

```text
Slice 1:
shared + wallet-core + memory storage + tests

完成后能用测试证明：
setup -> backup state -> lock -> unlock -> create HD -> import PK -> export -> remove imported
```

第二轮：

```text
Slice 2:
wallet-service + lockout + browser storage + tests
```

第三轮：

```text
Slice 3:
wallet-vue + demo + 手工验收
```

## 11. 风险与处理

### 11.1 浏览器运行时的安全边界

浏览器内嵌模式无法像 Electron 主进程那样强隔离 UI 和 signer。P0 先通过模块/API 边界降低误用风险；如果宿主需要更强隔离，后续提供 Electron/Tauri/native service adapter。

### 11.2 scrypt 性能

`N=131072,r=8,p=1` 对桌面可接受，但浏览器低端设备可能慢。P0 需要记录 unlock 耗时；如果 demo 体验太差，可支持可配置 KDF 参数，但默认仍保留强参数。

### 11.3 IndexedDB 原子写语义

浏览器没有文件系统 rename。P0 的 `IndexedDbStorageAdapter` 用 IndexedDB 单事务 current/bak 双 slot 模拟；`BrowserStorageAdapter` 仅作为 localStorage fallback：

```text
write:
1. current -> bak
2. write new current

read:
1. try current
2. if current invalid and bak valid, expose recovery path
```

### 11.4 私钥导出到 UI

这是 P0 最大暴露点。必须做到：

- 只在 `ExportPrivateKeyModal` reveal 阶段存在。
- close 时清空 state。
- 不写 log。
- 不进入 debug panel。
- P0.1 已加 60 秒倒计时隐藏与 clipboard clear 提醒；后续可再加真实剪贴板自动清理能力。

## 12. 后续 P1/P2

当前已落地的 P1/P2 子集：

- `signMessage`
- `signTypedData`
- `signTransaction`
- selected account signing smoke
- EVM balance
- native transfer
- ERC20 balance / transfer
- account discovery
- watch-only
- minimal EIP-1193-style provider
- read-only provider RPC passthrough
- configured multi-chain registry / provider chain switching
- runtime chain addition / provider wallet_addEthereumChain
- transaction approval modal
- common transaction risk analysis
- host-provided ABI/simulation risk analyzer
- vault migration framework
- hardware account metadata + injected signer adapter
- agent account metadata + injected signer adapter
- encrypted transaction/signing activity index
- host-provided Keychain / biometric secure unlock adapter

明确不在当前底层范围：

- built-in hardware device SDK / transport

## 13. 产品化路线补充

P0/P1 的实现状态只代表“钱包服务内核”已经可用，不代表产品形态已经接近成熟 embedded wallet 平台。后续产品化优先级以竞品差距文档为补充输入：

- `docs/70-market-competitor-gap-analysis.md`

当前推荐的下一批方向：

1. 真实宿主模板与兼容性矩阵：Vue/Vite、Next/React、Electron/Tauri、local-service。
2. 真实 dApp 兼容回归：viem/wagmi、EIP-6963、WalletConnect WalletKit。
3. 交易确认 UI 深化：余额变化、合约标签、approval/revoke dashboard。
4. token discovery / NFT / spam token 过滤。
5. 安全白皮书、threat model、第三方审计准备。
