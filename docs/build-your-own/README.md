# 自研 HD 钱包开发资料包

这份资料不是还原 BarkX Assistant 源码，而是把它的 HD 钱包设计拆成一套可复用的开发蓝图，方便你以后新建项目时直接参考。

## 建议阅读顺序

1. `01-product-requirements.md` — 先明确要做什么、不做什么。
2. `02-architecture.md` — 看模块怎么拆、信任边界怎么划。
3. `03-vault-and-crypto-spec.md` — 最关键：vault 数据结构、KDF、加密、备份策略。
4. `04-hd-account-design.md` — HD 派生、账户模型、imported 私钥区别。
5. `05-api-contracts.md` — 主进程/服务层 API 契约，可直接转成 Electron IPC、HTTP、Tauri command 或移动端 bridge。
6. `06-ui-flows.md` — 创建、导入、备份、解锁、导出、删除等交互流程。
7. `07-security-hardening.md` — 安全加固项和上线前必须检查的点。
8. `08-test-plan.md` — 单测、集成、手工验收清单。
9. `09-implementation-roadmap.md` — 分阶段实现路线。
10. `10-pitfalls.md` — 做钱包时最容易踩的坑。

## 这套资料借鉴了什么

来自对 BarkX Assistant Preview V1.8 的逆向分析：

- BIP39 助记词 + BIP32/EVM path：`m/44'/60'/0'/0/index`
- 本地 vault：`scrypt` 派生 key + `aes-256-gcm` 加密
- HD account 只保存 `hdIndex`，不保存私钥
- imported account 保存加密 private key
- 首次创建强制备份门
- 导出私钥、删除 imported account 需要重新输入密码
- renderer/UI 不直接持有 signer，签名集中在可信服务层

## 推荐新项目目录结构

```text
my-hd-wallet/
├─ apps/
│  ├─ desktop/                 # Electron / Tauri / Web shell
│  └─ mobile/                  # 可选
├─ packages/
│  ├─ wallet-core/             # HD、vault、crypto、account、signer，不依赖 UI
│  ├─ wallet-ipc/              # desktop bridge / service API
│  ├─ wallet-ui/               # Login、BackupGate、Wallet、Export modal
│  └─ shared/                  # 类型、错误码、链配置
├─ docs/
└─ tests/
```

最小 MVP 可以先做：

```text
src/
├─ wallet/
│  ├─ crypto.ts
│  ├─ hd.ts
│  ├─ vault.ts
│  ├─ signer.ts
│  ├─ errors.ts
│  └─ types.ts
├─ bridge/
│  └─ wallet-api.ts
└─ ui/
   ├─ Login.tsx
   ├─ BackupGate.tsx
   ├─ Wallet.tsx
   └─ ExportPrivateKeyModal.tsx
```
