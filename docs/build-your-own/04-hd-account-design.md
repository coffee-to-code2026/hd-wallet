# 04. HD 账户设计

## 1. 标准

EVM 钱包建议用：

```text
BIP39 mnemonic
BIP32 HD tree
BIP44 derivation path
coin type 60
```

默认路径：

```text
m/44'/60'/0'/0/<addressIndex>
```

其中：

| 字段 | 值 | 含义 |
| --- | --- | --- |
| purpose | `44'` | BIP44 |
| coin type | `60'` | Ethereum |
| account | `0'` | 第一个账户组 |
| change | `0` | 外部地址 |
| address index | `0..n` | 第几个地址 |

## 2. 助记词词数

BarkX 只用了 12 词。你新项目建议支持：

```ts
[12, 15, 18, 21, 24]
```

创建时默认 12 词即可：

- 用户体验好。
- 主流钱包兼容。
- 128-bit entropy 对普通钱包足够。

如果面向高资产用户，可以提供 24 词高级选项。

## 3. Passphrase

BIP39 支持 passphrase。MVP 建议不做，因为：

- 用户容易把 passphrase 当密码，导致恢复失败。
- UI 解释成本高。
- 一旦忘记 passphrase，助记词也恢复不出同一钱包。

如果要做，必须在恢复页面明确：

```text
Recovery phrase + passphrase 共同决定钱包。
passphrase 不是本地解锁密码。
```

## 4. Account discovery

恢复助记词时，通常只派生 index 0。更好的体验：

1. 派生前 20 个地址。
2. 批量查询交易数/余额。
3. 找到有历史的账户自动加入。
4. 遵循 gap limit，例如连续 20 个空地址后停止。

MVP 可先只派生 index 0，后续加“扫描账户”。

## 5. `nextHdIndex`

创建新账户时：

```text
addressIndex = nextHdIndex
nextHdIndex += 1
```

不要用 `accounts.length` 作为 index，因为：

- imported account 会混在列表里。
- HD account 未来可能隐藏。
- 删除/隐藏会让 length 不可靠。

## 6. HD 账户不要物理删除

原因：

- HD 地址属于同一助记词的确定性序列。
- 删除 index 3 后，用户以后恢复可能仍能扫出来。
- 删除会造成“为什么恢复后又出现”的困惑。

建议：

```ts
hidden: true
```

UI 默认隐藏，提供“显示隐藏账户”。

## 7. 保存 path 还是 index

BarkX 只保存 `hdIndex`。新项目建议两个都保存：

```ts
{
  type: 'hd',
  hdIndex: 5,
  path: "m/44'/60'/0'/0/5"
}
```

好处：

- 以后支持不同 path 时不破坏老账户。
- 导入 Ledger/硬件钱包 path 更清楚。

## 8. 地址重复检测

创建/导入都要查重：

```ts
if accounts.some(a.address.toLowerCase() === newAddress.toLowerCase()) {
  throw ACCOUNT_EXISTS
}
```

注意 EVM 地址 checksum 不同但地址相同。

## 9. Imported account

导入 private key 流程：

```text
normalize 0x prefix
validate 64 hex
privateKeyToAccount
check duplicate
encrypt private key with dkey
store as imported
```

删除 imported account 前必须：

- 明确提示“删除后只能靠你自己的备份恢复”。
- 重新输入密码。
- 可选要求输入账户名或地址后 4 位。

## 10. 导出私钥

HD：

```text
decrypt mnemonic
mnemonicToAccount(mnemonic, { path or addressIndex })
return child private key
```

Imported：

```text
decrypt imported key
return private key
```

统一要求 fresh password，不要用已解锁 session 直接导出。
