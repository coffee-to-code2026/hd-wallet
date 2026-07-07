# 08. 测试计划

状态同步日期：2026-07-06。

标记说明：

- `[x]` 已有自动化测试、构建验证或最近手工验收覆盖。
- `[~]` 部分覆盖，或需要宿主/真实环境继续验收。
- `[ ]` 未覆盖。

## 1. Crypto 单测

- [x] `deriveKey` 同 password+salt 输出稳定。
- [x] 不同 salt 输出不同 key。
- [x] `encrypt/decrypt` 往返成功。
- [x] 错 key 解密失败。
- [x] 篡改 `ct` 解密失败。
- [x] 篡改 `tag` 解密失败。
- [x] IV 每次不同。

## 2. HD 单测

- [x] 固定 mnemonic + index 0 派生地址稳定。
- [x] index 0/1/2 地址不同。
- [x] path `m/44'/60'/0'/0/0` 与预期一致。
- [x] invalid mnemonic 抛 `INVALID_MNEMONIC`。
- [x] 12/15/18/21/24 词校验。
- [x] normalize 空格和大小写。

## 3. Vault 单测

### setup

- [x] 新 vault 创建成功。
- [x] 返回 mnemonic 和 account。
- [x] 落盘 vault 不包含明文 mnemonic。
- [x] 初始 `hdBackedUp=false`。
- [x] 初始账户为 HD index 0。
- [x] 重复 setup 抛 `VAULT_EXISTS`。

### setupFromMnemonic

- [x] 导入合法 mnemonic 成功。
- [x] 导入后 `hdBackedUp=true`。
- [x] 返回 account 不返回 mnemonic。
- [x] 非法 mnemonic 失败。

### unlock

- [x] 正确密码解锁成功。
- [x] 错误密码 `BAD_PASSWORD`。
- [x] unsupported version 失败。
- [x] 解锁后 signer map 包含 HD/imported signer。
- [x] lock 后 signer map 清空。

### changePassword

- [x] 当前密码错误时失败。
- [x] 新密码不符合 policy 时失败。
- [x] current/backup vault slots 都被新密码 re-encrypt。
- [x] 旧密码不能再 unlock/export，即使 backup slot 存在。
- [x] 新密码 unlock/export 正常。
- [x] imported key、mnemonic、activity re-encrypt 后仍可用。

### account

- [x] createAccount 使用 nextHdIndex。
- [x] createAccount 后 nextHdIndex +1。
- [x] import private key 成功。
- [x] invalid private key 失败。
- [x] duplicate address 失败。
- [x] rename 成功。
- [x] hide HD 成功。
- [x] remove imported 成功。
- [x] remove HD 失败。
- [x] watch / hardware / agent account metadata-only 行为覆盖。

### export

- [x] export HD 需要正确密码。
- [x] export imported 需要正确密码。
- [x] wrong password 失败。
- [x] HD 导出值与 mnemonic 派生 private key 一致。
- [x] imported 导出值与导入 private key 一致。

## 4. API / IPC / HTTP 测试

- [x] locked 状态下 wallet list 抛 `LOCKED` 或返回空 public state。
- [x] public account 不含 secret 字段。
- [x] `peekMnemonicForBackup` 只在未备份时可用，且必须 fresh password。
- [x] `confirmBackup` 后 `peekMnemonicForBackup` 抛 `ALREADY_BACKED_UP`。
- [x] `resetDevice` 要求 fresh password + 强确认。
- [x] `changePassword` local-service route / local-client body 映射已覆盖。
- [x] export private key 不进入 service events / activity 测试数据。
- [x] local-service bearer auth、错误码 envelope、JSON-RPC route 有覆盖。

## 5. UI 手工验收

- [x] 首次打开显示 create/import。
- [x] 创建后进入备份门。
- [x] 备份 quiz 错误不能继续。
- [x] 备份 quiz 正确进入钱包。
- [x] 中途退出后再次解锁仍进入备份门。
- [x] 导入助记词后直接进入钱包。
- [x] 创建第二个 HD account 成功。
- [x] 导入 private key 显示 Imported badge。
- [x] HD 账户菜单没有 Remove。
- [x] imported 账户菜单有 Remove。
- [x] 导出私钥 modal 三步正常。
- [x] 关闭导出 modal 后再次打开不残留旧私钥。
- [x] change password modal 已接入默认 UI，并已用真实浏览器手工回归：创建钱包、完成 backup gate、修改密码、旧密码解锁失败、新密码解锁成功、reset 清理测试 vault。

## 6. 破坏性测试

- [x] vault.json 被截断。
- [x] encrypted mnemonic tag 被篡改。
- [x] vault.json version 未知。
- [x] accounts 里有重复地址。
- [x] selected 指向不存在账户。
- [~] imported key blob 解密失败会在 unlock/build signer 阶段归类为 corrupted；可补更窄单测。
- [x] nextHdIndex 小于已有最大 hdIndex。

处理策略：

- 可恢复问题：启动时 repair 或从 backup 恢复。
- 密文篡改：拒绝解锁，或 current 损坏时从 valid backup 恢复。
- selected 不存在：回退第一个可用账户。
- nextHdIndex 异常：设置为 `max(hdIndex)+1`。

## 7. 性能测试

- [ ] scrypt 解锁耗时记录。
- [ ] 低端机器创建/解锁耗时记录。
- [ ] 100 个账户解锁 signer rebuild 耗时。
- [ ] 账户扫描 20/50/100 地址耗时。

目标：

- 桌面解锁 < 1s 最好，< 2s 可接受。
- 移动端需要单独调 KDF 参数。
