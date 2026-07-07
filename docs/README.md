# BarkX Assistant Preview V1.8 — HD 钱包模块逆向资料

> 逆向来源：`BarkX Assistant Preview.app/Contents/Resources/app.asar`，已解包到 `/tmp/barkx_source/out/`。
> 重点源文件：`/tmp/barkx_source/out/main/index.js`、`/tmp/barkx_source/out/preload/index.js`、`/tmp/barkx_source/out/renderer/assets/index-CPvAfq2_.js`。

## 结论摘要

这个 Electron app 内置了一个本地 HD 钱包，核心类是主进程里的 `WalletVault`。它不是接外部钱包，而是在本机 `userData/vault.json` 里保存加密后的助记词、导入私钥和账户列表；解锁后主进程在内存里重建 viem local account signer，再给 Wallet 页面、dApp WebView、Agent sidecar 使用。

核心设计：

- **HD 标准**：BIP39 助记词 + BIP32 派生，EVM 默认路径：`m/44'/60'/0'/0/<hdIndex>`。
- **vault 版本**：仅支持 `version: 2`，旧格式直接 `UNSUPPORTED_VAULT`。
- **加密**：密码经 `scrypt(N=131072,r=8,p=1)` 派生 32 字节 key；秘密字段用 `aes-256-gcm` 加密。
- **账户类型**：
  - `hd`：只保存 `hdIndex`，私钥每次从 encrypted mnemonic + index 重新派生。
  - `imported`：保存被 `dkey` 加密的原始 private key。
- **备份门**：首次创建新助记词后 `hdBackedUp=false`，必须通过备份 quiz 才进 app；导入助记词则直接 `hdBackedUp=true`。
- **导出/删除保护**：导出 private key、删除 imported account 都要求重新输入密码；HD 账户不能删除。
- **签名出口**：所有签名集中走主进程 `signerFor()` / `walletClientFor()` / `humanWalletClientFor()`，renderer 默认拿不到私钥，只有 `wallet:exportPrivateKey` 明确导出。

## 文件索引

Docs site:

```bash
yarn docs:dev
yarn docs:build
```

| 文件 | 内容 |
| --- | --- |
| `00-aligned-requirements.md` | 已和 Zane 对齐的自研 HD Wallet Service Kit 需求基线 |
| `01-module-map.md` | HD 钱包相关模块、源码位置、IPC 边界 |
| `02-data-model.md` | `vault.json`、账户对象、加密 blob、错误码 |
| `03-flows.md` | 创建、导入、解锁、备份、派生、导出、删除、签名流程 |
| `04-reconstructed-pseudocode.md` | 按源码重构的伪代码，便于后续照着实现 |
| `05-security-and-reuse.md` | 安全设计、风险点、可直接借鉴点 |
| `10-quickstart.md` | 开发者快速接入：service、Vue UI、connectors、registry、policy |
| `11-implementation-plan.md` | 基于已对齐需求的分阶段实现计划 |
| `50-local-service-daemon-plan.md` | 本地钱包服务 / daemon 开发文档、协议边界、任务分配 |
| `21-ecosystem-connectors.md` | EIP-1193、EIP-6963、viem、wagmi、RainbowKit、WalletConnect 接入 |
| `22-risk-simulation-policy.md` | transaction simulation、risk analyzer、policy engine v1 |
| `23-chain-token-registry.md` | host-owned chain/token registry 产品化说明 |
| `40-release-smoke.md` | npm tarball + 外部 Vite/Vue host release smoke 流程 |
| `60-local-service-integration.md` | local-service 启动、配对、HTTP、事件、IPC 集成 |
| `61-wallet-local-client-api.md` | local-service client SDK API |
| `62-local-service-release.md` | local-service 发布检查清单 |
| `63-ethers-adapter.md` | ethers v6 通过 local-service 后端接入的适配器说明 |
| `64-release-readiness.md` | 发版前包结构、exports、docs、CI、npm 发布策略总清单 |
| `65-compatibility-matrix.md` | Runtime、connector、dApp 生态兼容矩阵与 live validation 待办 |
| `70-market-competitor-gap-analysis.md` | 市场竞品差距分析、产品化路线和下一批优先级 |
| `source-map.json` | 关键符号与解包源码行号映射 |
| `build-your-own/` | 自研 HD 钱包开发资料包：需求、架构、加密规格、API、UI、安全、测试、路线图 |
| `evidence/main-hd-wallet-excerpts.js.txt` | 主进程 HD 钱包、vault、IPC、signer 关键源码摘录（带原始行号） |
| `evidence/preload-wallet-api-excerpt.js.txt` | preload 暴露的 auth/wallet API 摘录 |
| `evidence/renderer-wallet-ui-excerpts.js.txt` | renderer 钱包 UI、备份门、导出/删除 modal 摘录 |

## 一句话理解架构

```mermaid
flowchart LR
  R["Renderer UI
Login / BackupGate / Wallet"] --> P["Preload bridge
window.barkx.*"]
  P --> I["IPC handlers
registerIpc()"]
  I --> V["WalletVault
主进程密钥库"]
  V --> F["userData/vault.json
AES-GCM encrypted"]
  V --> S["viem local signers
HD / imported"]
  S --> A["Wallet send / dApp / Agent signer"]
```

## 最重要的调用链

```text
首次创建：Login.submit -> auth:setup -> WalletVault.setup -> generateMnemonic -> createAccount -> BackupGate
导入助记词：Login.submit -> auth:setupFromMnemonic -> validate mnemonic -> createAccount -> enter app
普通解锁：Login.submit -> auth:unlock -> WalletVault.unlock -> rebuild signers -> backup gate or app
创建地址：Wallet.create -> wallet:create -> WalletVault.createAccount -> mnemonicToAccount(addressIndex=nextHdIndex)
导出私钥：ExportModal.reveal -> wallet:exportPrivateKey -> fresh password check -> derive/decrypt key
签名交易：Wallet/dApp/Agent -> signer handler -> WalletVault.signerFor -> viem account.sign*
```

## 关键源码位置

- `WalletVault`：`/tmp/barkx_source/out/main/index.js:19219-19601`
- HD 派生：`/tmp/barkx_source/out/main/index.js:16148-16582`
- IPC：`/tmp/barkx_source/out/main/index.js:23085-23142`
- Preload API：`/tmp/barkx_source/out/preload/index.js:1-40`
- Login / BackupGate：`/tmp/barkx_source/out/renderer/assets/index-CPvAfq2_.js:48602-48888`
- Wallet / Import / Export：`/tmp/barkx_source/out/renderer/assets/index-CPvAfq2_.js:51659-52207`
- App 备份门调度：`/tmp/barkx_source/out/renderer/assets/index-CPvAfq2_.js:52980-53100`
