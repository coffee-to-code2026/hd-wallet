# 07. 安全加固清单

状态同步日期：2026-07-06。

标记说明：

- `[x]` 已实现，并已有自动化测试、构建验证或最近手工验收覆盖。
- `[~]` 已有核心能力，但依赖宿主配置、仅部分覆盖，或仍需要更强产品化。
- `[ ]` 未完成，或不属于当前默认交付范围。

## 1. 密钥与存储

- [x] mnemonic/private key 不明文落盘。
- [x] vault 使用强 KDF：scrypt。
- [x] AES-GCM 每次随机 12-byte IV。
- [x] wallet key 与 profile key 分离。
- [x] vault schema 有 version 与 kdf 参数。
- [x] 写 vault 使用 tmp/current + backup/recovered 语义；FileStorageAdapter 使用 tmp + rename。
- [x] 有 `.bak` / backup slot 恢复策略。
- [x] FileStorageAdapter 对 current/backup/temp 文件强制 `0600`，目录尽量 `0700`。
- [x] 敏感字段不进入 service events、activity、debug public state 或默认 UI。
- [x] change password 会使用新 salt/profileSalt/kdf 重新加密 mnemonic、imported keys、activity，并覆盖 current/backup，避免旧密码从 backup 恢复。

## 2. API 边界

- [x] list account 不返回 `hdIndex`、encrypted key、mnemonic、path、passphrase。
- [x] 只有 `setup()` / backup reveal 返回 mnemonic；只有 export API 返回 plaintext private key。
- [x] backup reveal API 必须 fresh password。
- [x] reset API 必须 fresh password + 强确认文本。
- [x] change password API 必须 fresh password，并计入 lockout。
- [x] export API 必须 fresh password。
- [x] remove imported 必须 fresh password。
- [x] unlock / setup / import / route 参数做 runtime validation 或 service/core 入口校验。
- [x] local-service error envelope 不返回 crypto stack。

## 3. UI 安全

- [x] mnemonic 页面禁用自动纠错/自动大写。
- [x] export modal 关闭后清空 private key state。
- [x] private key reveal 60 秒倒计时自动隐藏。
- [x] copy private key 后提示用户清理剪贴板。
- [ ] 系统剪贴板自动清理还没做。
- [x] 未备份助记词时强制 gate。
- [x] 导入助记词和导入私钥在 UI 上明确区分。
- [x] change password 默认 UI 已提供独立 modal，成功后不改变账户/助记词逻辑。

## 4. 运行时

- [x] lock 时清空 signer map 和 runtime secret 引用。
- [~] lock / reset 会清空 service/provider public state；外部 approvalRequester 的 pending approval 是否统一取消，仍取决于宿主 controller，后续可继续硬化。
- [x] unlock 与 fresh-password 敏感动作失败有 lockout。
- [x] 自动锁定。
- [ ] 应用退出前 lock 属于宿主生命周期集成，当前 SDK 未强制。
- [x] local-service 默认绑定 loopback，并使用 bearer token / query token 保护。
- [x] secure unlock adapter 为宿主注入；change password 后会尽量更新已启用的 secure unlock secret，失败则尝试移除旧 secret。

## 5. 签名审批

- [~] native transfer 走 approval pipeline；是否强制弹窗取决于宿主是否配置 `approvalRequester`。
- [~] ERC20/ERC721/ERC1155 transfer / approval 可通过 transaction risk analyzer 识别；是否强制弹窗取决于宿主 approval 配置。
- [x] approve / setApprovalForAll 高风险提示。
- [x] typed data 展示 domain、primaryType、关键字段。
- [~] personal_sign 展示原文或 raw hex；更友好的 hex 解码 UI 可继续优化。
- [x] 本地 approval controller 支持并发审批串行化。

## 6. 依赖与构建

- [ ] 钱包核心依赖版本仍使用 semver range，发布前可改为 lockfile + pinned release policy。
- [x] 不在 renderer 里直接实现 Node crypto 钱包 secret 逻辑；默认 UI 调 service API。
- [ ] CSP 禁止远程脚本需要宿主应用配置，当前 SDK 未强制。
- [ ] Electron 关闭不必要的 Node integration 需要宿主 shell 配置。
- [ ] preload API 最小化需要 Electron/Tauri 宿主 adapter 示例继续补齐。

## 7. 高级加固

- [x] macOS Keychain / Windows Credential Manager / Android Keystore 类能力已有 host-provided secure unlock adapter 边界。
- [x] Touch ID / biometrics 可通过 host-provided secure unlock adapter 接入。
- [x] 助记词重新 reveal 需要 fresh password。
- [x] 私钥显示倒计时自动隐藏。
- [x] 硬件钱包已有 metadata + injected signer adapter；内置 Ledger/Trezor/Keystone transport 不在当前底层范围。
- [x] watch-only account。
- [x] 多链账户扫描 / HD discovery。
- [ ] 云备份、多设备同步、MPC、AA/passkey/social recovery 不在当前默认范围。
