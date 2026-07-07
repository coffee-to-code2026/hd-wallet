# 10. 常见坑

## 1. 只在 UI 校验密码强度

问题：攻击者或 bug 可以绕过 UI 直接调用服务层。

做法：服务层 `setup/setupFromMnemonic/changePassword` 必须校验 password policy。

## 2. 用 accounts.length 作为 HD index

问题：imported account、隐藏账户、删除账户都会让 length 不可靠。

做法：单独维护 `nextHdIndex`。

## 3. 删除 HD 账户

问题：恢复助记词后账户可能又出现，用户困惑。

做法：HD 账户只隐藏，不物理删除。

## 4. 导出私钥只看 unlocked 状态

问题：用户离开电脑但 app 未锁定，别人可直接导出。

做法：导出必须 fresh password。

## 5. 把助记词导入和私钥导入混为一谈

问题：用户不理解主种子和独立私钥区别。

做法：UI 上明确：

- Import recovery phrase：恢复整个 HD 钱包。
- Import private key：添加一个独立地址。

## 6. 不保存 KDF 参数

问题：以后调参数后老 vault 无法解。

做法：vault 内保存 `kdf` 或至少保存 `scryptN`。

## 7. AES-GCM IV 复用

问题：同 key 下 IV 复用会破坏安全性。

做法：每次加密随机 12-byte IV。

## 8. 直接覆盖写 vault

问题：断电/崩溃导致 vault 半截。

做法：tmp + rename，最好加 bak。

## 9. 把 crypto exception 直接显示给用户

问题：泄漏内部细节，文案难懂。

做法：统一映射成 `BAD_PASSWORD`、`VAULT_CORRUPTED` 等。

## 10. 忘记清理导出私钥 UI state

问题：modal 关闭后 private key 仍在 React/Vue state。

做法：关闭时清空 state，复制后可提示清理剪贴板。

## 11. 只支持 12 词导入

问题：用户可能用 24 词钱包。

做法：创建默认 12 词，但导入支持 12/15/18/21/24。

## 12. 不做账户扫描

问题：恢复助记词后用户找不到 index > 0 的老地址。

做法：MVP 可先只 index 0，但路线图要加 account discovery。

## 13. signer 分散在业务代码

问题：私钥/签名逻辑难审计。

做法：所有签名都走 `walletService.signerFor(address)`。

## 14. dApp grant 过度宽松

问题：用户授权一次后，高风险 transfer 被自动放行。

做法：native transfer、token transfer、approve 这类动作强制人工确认或强提示。

## 15. 明文 profile 注入

问题：如果 settings/session 支持明文 fallback，攻击者可植入配置。

做法：新版本 profile 数据也用 pkey 加密；不信任明文 fallback。
