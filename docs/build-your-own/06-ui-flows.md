# 06. UI 流程设计

## 1. 首次进入

```mermaid
flowchart TD
  A["打开应用"] --> B{"vault exists?"}
  B -->|"否"| C["选择：创建 / 导入助记词"]
  B -->|"是"| D["输入密码解锁"]
  C --> E["创建新钱包"]
  C --> F["导入助记词"]
  E --> G["设置密码 + 确认密码"]
  F --> H["输入助记词 + 设置密码"]
  G --> I["显示助记词备份门"]
  H --> J["进入钱包"]
  I --> K["随机词位 quiz"]
  K --> J
  D --> L{"backedUp?"}
  L -->|"否"| I
  L -->|"是"| J
```

## 2. 创建钱包页面

字段：

- password
- confirm password
- 可选 word count：12 / 24

校验：

- password >= 8
- password === confirm password
- 用户已同意风险/条款，可选

成功后：

- 调 `auth.setup`
- 拿到 mnemonic
- 进入 BackupGate

## 3. 导入助记词页面

字段：

- mnemonic textarea
- password
- confirm password
- 可选 passphrase

校验：

- word count in `[12,15,18,21,24]`
- trim/lowercase/collapse spaces
- 服务层做真正 BIP39 校验

成功后：

- `auth.setupFromMnemonic`
- `hdBackedUp=true`
- 进入钱包

## 4. BackupGate

步骤：

1. 展示助记词网格。
2. 强提示：不要截图、不要分享、丢失无法恢复。
3. 用户点击“我已写下”。
4. 随机抽 2-3 个词位。
5. 用户输入对应单词。
6. 匹配后 `confirmBackup`。

设计建议：

- 不提供复制全部助记词按钮，或者默认隐藏。
- 禁止自动拼写/自动大写。
- 允许返回上一步重新看词。
- 未完成备份，下次解锁继续进 BackupGate。

## 5. 钱包主页

区域：

- 账户列表
- 当前账户地址
- 余额
- Send / Receive
- Create account
- Import private key
- Account menu

账户列表：

```text
Account 1       0x1234...abcd
Account 2       0xabcd...9999
Imported Key    0x8888...7777  [Imported]
```

右键菜单：

- Rename
- Export private key
- Hide account：HD/imported 都可
- Remove account：仅 imported 显示

## 6. 导出私钥 Modal

三步：

```text
Warning -> Re-enter password -> Reveal private key
```

Reveal 页面：

- 显示 private key
- 可选 QR
- Copy 按钮
- Done 关闭

关闭时：

```ts
setPrivateKey('')
setQr('')
setPassword('')
```

## 7. 删除 imported Modal

内容：

```text
你将删除 Imported Account xxx。
如果你没有在别处备份私钥，该账户将无法恢复。
请输入钱包密码确认。
```

可加强：

- 输入账户名。
- 输入地址后 4 位。
- 删除后 toast。

## 8. 锁定与自动锁

建议：

- 默认 15 分钟无操作自动锁。
- 用户可改 5/15/30/60 分钟。
- 系统 sleep/resume 后可选择重新锁。
- 手动 Sign out 立即锁。

## 9. 错误文案

| code | 用户文案 |
| --- | --- |
| `BAD_PASSWORD` | 密码不正确 |
| `LOCKED_OUT` | 尝试次数过多，请等待 n 秒 |
| `INVALID_MNEMONIC` | 助记词无效，请检查顺序和拼写 |
| `ACCOUNT_EXISTS` | 该地址已存在 |
| `INVALID_PRIVATE_KEY` | 私钥格式无效 |
| `CANNOT_REMOVE_HD` | 助记词派生账户不能删除，可选择隐藏 |
| `ALREADY_BACKED_UP` | 助记词已确认备份，不能再次显示 |
| `LOCKED` | 钱包已锁定，请重新解锁 |
