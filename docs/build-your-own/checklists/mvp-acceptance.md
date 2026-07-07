# MVP 验收清单

状态同步日期：2026-07-06。

标记说明：

- `[x]` 已实现，并已有自动化测试、构建验证或最近手工验收覆盖。
- `[~]` 已有核心能力，但依赖宿主配置、仅部分覆盖，或仍需要更强产品化。
- `[ ]` 未完成，或不属于当前默认交付范围。

## 创建/备份

- [x] 新用户可以创建钱包。
- [x] 创建后能看到 12 词助记词。
- [x] 助记词不明文出现在 vault 文件。
- [x] 备份 quiz 未通过不能进入钱包。
- [x] 中途退出后再次解锁仍进入备份门；重新 reveal 需要 fresh password。
- [x] confirm backup 后不能再 peek mnemonic。

## 恢复

- [x] 可以用 12/15/18/21/24 词助记词恢复钱包。
- [x] 恢复后 index 0 地址与原钱包一致。
- [x] 恢复流程不再强制备份门。

## 账户

- [x] 可以创建多个 HD account。
- [x] HD account 派生路径正确：`m/44'/60'/0'/0/<index>`。
- [x] 可以导入 private key。
- [x] 重复地址不能导入。
- [x] imported account 可以删除，且必须 fresh password。
- [x] HD account 不能删除，只能隐藏。
- [x] watch / hardware / agent account 有 metadata-only 支持，且不暴露私钥。

## 安全

- [x] 错密码不能解锁。
- [x] 连续错密码触发 lockout。
- [x] 导出私钥必须重新输密码。
- [x] 删除 imported 必须重新输密码。
- [x] 修改密码必须输入当前密码，并会 re-encrypt current/backup vault slots。
- [x] lock 后不能签名。
- [x] UI account list 不含 secret 字段。
- [x] reset 需要 fresh password + `ERASE LOCAL VAULT` 强确认。

## 签名/交易

- [x] selected account 可以 sign message。
- [x] HD/imported account 都可签名。
- [x] typed data、transaction、native transfer、ERC20 transfer 走同一 signing/approval pipeline。
- [x] 交易签名前可展示审批信息、风险说明、simulation/policy 信息。
- [x] 拒绝审批不会签名。

## 链与资产

- [x] 默认内置 Ethereum 与 BSC Testnet。
- [x] 其余 EVM chain 支持宿主/用户自定义添加、查看、编辑、删除、选择。
- [x] ERC20 token metadata 属于宿主配置层，支持 CRUD、余额读取和 transfer。
- [x] chain/token metadata 不写入 encrypted vault。

## 稳定性

- [x] 重启后能解锁并看到账户。
- [x] vault 写入中断或 current 损坏时有 backup 恢复策略。
- [x] selected account 异常时能自动回退。
- [x] next HD index 异常时能修复到 `max(hdIndex)+1`。
