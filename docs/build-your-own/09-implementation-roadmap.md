# 09. 实现路线图

## Phase 0：技术选型

决定：

- 桌面：Electron / Tauri
- 前端：React / Vue
- 钱包库：viem / ethers
- HD 库：viem accounts / @scure/bip39 + @scure/bip32
- KDF：scrypt / Argon2id
- 存储：本地文件 / Secure storage

推荐 MVP：

```text
Electron + React + TypeScript + viem + Node crypto scrypt/aes-gcm
```

## Phase 1：wallet-core

实现：

- types
- errors
- crypto
- hd
- vault

验收：

- 单测覆盖 setup/unlock/create/import/export/remove。
- vault 不含明文 secret。

## Phase 2：服务层 API

实现：

- Electron IPC / Tauri command。
- preload bridge。
- runtime validation。
- login guard。

验收：

- UI 只能通过窄 API 操作钱包。
- 错误码稳定。

## Phase 3：初始化 UI

实现：

- create/import choose page。
- password form。
- mnemonic import form。
- BackupGate。

验收：

- 新建强制备份。
- 导入助记词直接进入。
- 未备份重复登录仍 gate。

## Phase 4：Wallet UI

实现：

- account list。
- create HD account。
- import private key。
- rename/hide。
- export private key。
- remove imported。

验收：

- HD/imported 行为差异正确。
- export/remove 重新校验密码。

## Phase 5：链上能力

实现：

- 余额读取。
- native send。
- ERC20 send。
- transaction history。
- receive QR。

验收：

- 发交易前预估 gas。
- 签名在服务层完成。

## Phase 6：dApp / Agent 可选

实现：

- EIP-1193 provider。
- approval panel。
- grant policy。
- local signer endpoint。

验收：

- dApp 无法拿 private key。
- 高风险动作强制弹窗。
- 并发签名被拒或排队。

## Phase 7：安全加固

实现：

- 原子写。
- backup vault。
- auto lock。
- clipboard 清理。
- crash 恢复。
- Keychain wrapping key 可选。

## 建议最小可发布版本

必须有：

- create wallet
- import mnemonic
- backup gate
- unlock/lock/reset
- HD create account
- import private key
- export private key with password
- remove imported with password
- local encrypted vault
- test plan 里核心单测通过

可以暂缓：

- token price

当前 kit 已补入：minimal dApp provider、Agent signer adapter、EVM multi-chain registry / runtime add-chain、hardware metadata + injected signer、watch-only account。非 EVM 多链、内置硬件 transport、云备份/多设备同步仍不属于当前底层范围。
