# 市场竞品差距分析

> 调研日期：2026-07-05
> 当前定位：本项目是 **Embeddable EVM HD Wallet Service Kit**，不是独立钱包 App。
> 对比口径：优先和 embedded wallet / wallet-as-a-service / wallet connector / key infra / smart account SDK 比较；MetaMask、Rabby、Coinbase Wallet 等消费级钱包只作为 UX 和安全能力参考。

## 1. 结论摘要

当前项目已经具备“本地优先的钱包服务内核”：

- encrypted vault
- HD / imported / watch / hardware metadata / agent metadata account
- Vue UI + headless service
- local-service daemon
- EVM 签名、native transfer、ERC20 balance / transfer
- chain CRUD、token CRUD
- minimal EIP-1193-style provider
- transaction approval + basic risk analyzer
- encrypted activity history

但成熟竞品已经把竞争点从“能创建钱包、能签名”推进到：

1. **Web2 化 onboarding**：email / SMS / social / passkey 登录，弱化助记词心智。
2. **Seedless / MPC / TEE / Passkey 恢复**：支持多设备、恢复、MFA、step-up auth。
3. **生态连接层**：WalletConnect、wagmi、RainbowKit、EIP-6963、mobile deeplink、QR session。
4. **Smart Account / Account Abstraction**：gas sponsorship、session key、batch transaction、paymaster。
5. **交易安全层**：交易模拟、余额变化预览、恶意合约检测、钓鱼域名检测、approval dashboard。
6. **开发者平台**：quickstart、recipes、examples、dashboard、analytics、webhooks、API key、policy engine。
7. **多端 SDK**：React、React Native、iOS、Android、Flutter、Unity、Node/server。

因此，当前最核心差距是：

```text
我们已经有“钱包服务内核”，但还缺“开发者生态接入层 + 主流用户 onboarding + 安全交易解释层”。
```

## 2. 竞品分组

### 2.1 Embedded Wallet / Wallet-as-a-Service

代表：

- Privy
- Dynamic
- Magic
- thirdweb In-App Wallet
- MetaMask Embedded Wallets / Web3Auth
- Coinbase CDP Non-Custodial Wallets
- Particle Network

这类产品主要解决：

- 用户不需要先理解助记词。
- 使用 email、phone、social、passkey 创建/恢复钱包。
- 宿主应用可把钱包作为登录、身份、支付和链上交互基础设施。
- 提供 dashboard、user management、webhooks、policy、gas sponsorship 等平台能力。

对我们的启示：

- 只提供 password + mnemonic/import private key，会显得偏传统钱包。
- 如果坚持 local-first，可以把“Web2 onboarding”做成可选 adapter，而不是强绑定云服务。
- 需要明确：我们是 self-hostable/local-first 替代方案，不是纯 SaaS 替代方案。

### 2.2 Wallet Connector / DApp 接入层

代表：

- WalletConnect / Reown AppKit
- RainbowKit
- MetaMask SDK
- Coinbase Wallet SDK
- Web3-Onboard

这类产品主要解决：

- dApp 如何快速接入多钱包、多链、多端。
- wallet session、QR code、deeplink、mobile handoff。
- wagmi / viem / EIP-1193 / EIP-6963 生态兼容。
- 统一连接 UI、chain switching、account exposure、permission flow。

对我们的启示：

- 当前 provider 是 minimal EIP-1193-style surface，还不是生态可发现、可连接的钱包。
- 如果要让宿主项目更容易使用，需要提供 connector adapter，而不是只暴露 service API。
- 对 Vue 项目友好还不够，至少需要 viem/wagmi/RainbowKit 风格的接入路径。

### 2.3 Key Infra / Enterprise Wallet Infra

代表：

- Turnkey
- Fireblocks
- Coinbase CDP
- Privy business wallets
- Dynamic server wallets

这类产品主要解决：

- 多租户 key management。
- MPC / TEE / policy engine。
- enterprise audit logs、approval workflow、risk assessment。
- emergency freeze、spend limit、allowlist、compliance、SLA。

对我们的启示：

- 当前项目是本地 vault + service，不是企业级 key infra。
- 但 local-service daemon 可以演进为 self-hosted signing service。
- 如果要面向企业或 agent signing，policy engine 和 audit log 会变成核心能力。

### 2.4 Smart Account / Account Abstraction

代表：

- Safe SDK
- ZeroDev
- Coinbase Smart Wallet
- Privy Smart Wallet
- Dynamic gas sponsorship
- Pimlico / Alchemy Account Kit 等 AA infra

这类产品主要解决：

- ERC-4337 / EIP-7702 smart account。
- gasless transaction / paymaster。
- batch transaction。
- session key / delegated permissions。
- social/passkey signers。

对我们的启示：

- 当前项目仍以 EOA 为主。
- `agent` account metadata 和 injected signer adapter 已经给 delegated signing 留了入口，但还没有 AA 层。
- 如果要做完整产品，AA 不一定 P0，但应作为 P1/P2 明确路线。

### 2.5 Consumer Wallet UX / Security Reference

代表：

- MetaMask
- Rabby
- Coinbase Wallet
- Phantom（非 EVM 为主，但 UX 值得参考）

这类产品主要提供参考：

- 交易确认页的信息结构。
- token approval 风险提示。
- 交易模拟和余额变化预览。
- 恶意地址/合约/域名提示。
- 账户、链、资产切换体验。

对我们的启示：

- 本项目不应做成独立钱包 App，但 confirmation UI、risk copy、activity history、asset display 可以参考这些成熟体验。
- Rabby 一类钱包的交易前模拟、安全扫描、合约解释，是当前交易安全层的明显 benchmark。

## 3. 我们当前的优势

### 3.1 Local-first / self-hostable 边界

和大部分 hosted embedded wallet 不同，本项目可以强调：

- 钱包 secret 默认留在本地 vault / local-service。
- 宿主项目通过 narrow APIs 接入。
- 可嵌入既有 Vue/Vite 产品，而不是替换成完整钱包 App。
- 可作为 local signer / desktop signer / agent signer 基础设施。

### 3.2 清晰的 service/core/UI 分层

当前边界：

```text
Host Project
-> wallet-vue / composables
-> wallet-service
-> wallet-core
-> encrypted vault / in-memory signer
```

优点：

- UI 不实现 crypto。
- Host 默认拿 public account state。
- mnemonic/private key/export 等敏感能力集中在 service/core。
- local-service daemon 给更强隔离提供了后续空间。

### 3.3 Account model 比普通 MVP 更完整

当前已覆盖：

- HD account
- imported private key account
- watch-only account
- hardware account metadata + injected signer adapter
- agent account metadata + injected signer adapter

这对后续接硬件钱包、远程签名器、agent policy engine、AA signer 都有价值。

### 3.4 已经有基础链上能力

当前已覆盖：

- EVM balance
- native transfer
- ERC20 balance / transfer
- multi-chain registry
- runtime chain addition/removal
- provider chain switching
- read-only RPC passthrough
- transaction approval
- basic transfer/approval risk analyzer
- encrypted activity history

这说明产品已经超过“只会创建钱包”的 SDK 雏形。

## 4. 主要差距清单

### 4.1 P0：完整产品感差距

| 差距 | 当前状态 | 成熟竞品常见能力 | 影响 |
| --- | --- | --- | --- |
| Quickstart / docs site | 已有 README、Quickstart、examples、docs site；recipes 还可继续扩 | 5-10 分钟接入、copy-paste examples、recipes | 开发者首次接入成本已降低，但还需更多真实宿主模板 |
| SDK 包装 | Vue 强，其他生态弱 | React、RN、iOS、Android、Flutter、Node | 市场面窄 |
| Connector adapter | 已有 EIP-1193、EIP-6963、viem custom transport、wagmi、RainbowKit | 更完整的钱包发现、权限、兼容性矩阵 | 基础 dApp 生态入口已具备，仍需更多真实 dApp 兼容测试 |
| WalletConnect 兼容 | 已有 WalletKit bridge / pairing controller / Vue panel | QR session、mobile handoff、WalletKit 生产集成 | 已有 PoC/adapter 边界，仍需真实 WalletConnect SDK 项目验收 |
| Provider 完整度 | minimal EIP-1193-style | 更完整的 permission/session/events/errors | dApp 兼容性不稳定 |
| 交易确认 UI | 有 approval/risk 基础 | 余额变化、合约标签、风险解释、模拟结果 | 安全感和信任感不足 |
| Chain/token 体验 | CRUD 已实现 | curated registry、token discovery、logo、price、NFT | 产品感偏 demo |
| 文档化安全模型 | 代码边界清晰 | threat model、安全白皮书、审计报告 | 商业信任不足 |

### 4.2 P1：竞争力差距

| 差距 | 说明 |
| --- | --- |
| Web2 onboarding | 当前主要是 password + mnemonic/import private key；竞品通常支持 email/SMS/social/passkey |
| Seedless recovery | 暂无云备份、多设备恢复、MPC key share、social recovery |
| MFA / step-up auth | 当前敏感操作主要依赖 fresh password；还缺 MFA、passkey step-up、scope-bound approval |
| MPC / TEE | 当前是本地 encrypted vault；竞品常强调 MPC、TEE、secure enclave |
| Policy engine | 目前只有基础 approval/risk analyzer；还缺 spend limit、allowlist、denylist、calldata policy、quorum |
| Smart Account | 暂无 ERC-4337 / EIP-7702、paymaster、session key、batch transaction |
| Gas sponsorship | 用户必须有原生 gas；竞品常支持 gasless |
| Onramp/offramp/swap/bridge | 暂未提供买币、卖币、换币、跨链 |
| External wallet linking | 还没有把 MetaMask / WalletConnect 等外部钱包作为同一 user identity 绑定 |
| 真实硬件钱包 SDK | 有 injected hardware signer adapter，但未内置 Ledger/Trezor/Keystone transport |
| 移动端 | 暂无 RN/iOS/Android/Flutter SDK、deeplink、QR session |
| Browser extension / discoverability | 项目不是独立钱包 App 是正确的，但如要作为通用 signer，还需 extension 或 WalletConnect bridge |

### 4.3 P2：平台化/商业化差距

| 差距 | 说明 |
| --- | --- |
| Dashboard | 缺 project、API key、users、wallets、policies、webhooks、logs |
| 多租户模型 | 当前更像 library/local daemon，不是 hosted platform |
| Billing / quota / rate limit | 商业 SDK 需要用量统计、限流、套餐 |
| SLA / status page | 企业采购通常关注 |
| Compliance / risk hooks | 缺 KYC/AML、sanction screening、transaction monitoring adapter |
| 第三方安全审计 | 钱包产品商业化前通常需要 |
| API 版本治理 | 已有 vault migration，但 SDK/API deprecation、compat matrix、migration guide 还不足 |
| Template ecosystem | 需要 Vue、React、Next、Node local-service、Electron/Tauri 示例工程 |

## 5. 建议产品路线

### 5.1 第一批：补“完整产品感”

目标：让开发者可以快速理解、快速接入、快速验证。

任务：

1. [x] 完整 README：定位、安装、quickstart、demo、security boundary。
2. [x] docs site 或至少结构化文档首页。
3. [x] Vue host integration 示例。
4. [x] Headless service 示例。
5. [x] local-service daemon 示例。
6. [x] viem/wagmi connector adapter。
7. [x] EIP-6963 provider announce。
8. [x] WalletConnect WalletKit 方案调研与最小实现。
9. [~] 交易确认 UI 升级：已有 risk/simulation/policy；余额变化、合约标签、revoke dashboard 仍可补。
10. [~] token/chain registry 产品化：已有 logo、price-source、RPC validation、默认列表；token discovery / NFT 仍可补。

### 5.2 第二批：补“安全竞争力”

目标：让签名和交易确认页接近成熟钱包安全体验。

任务：

1. transaction simulation adapter。
2. Tenderly / Blockaid / 自建模拟服务 adapter。
3. 钓鱼域名 / 恶意合约风险 adapter。
4. token approval dashboard。
5. revoke approval flow。
6. address poisoning 检测。
7. policy engine v1：
   - spend limit
   - token allowlist / denylist
   - contract allowlist / denylist
   - method selector policy
   - per-dapp permission
8. MFA / step-up auth abstraction。

### 5.3 第三批：补“高级钱包能力”

目标：追上 smart wallet / embedded wallet 的主流卖点。

任务：

1. ERC-4337 smart account adapter。
2. EIP-7702 路线评估。
3. paymaster / gas sponsorship adapter。
4. session key / delegated signing。
5. batch transaction。
6. passkey account / secure enclave unlock 产品化。
7. seedless backup / recovery 方案设计。
8. Ledger / Trezor / Keystone adapter。

### 5.4 第四批：平台化

目标：从 SDK/local service 走向可商业化平台。

任务：

1. dashboard。
2. project / API key 管理。
3. user / wallet 管理。
4. webhooks。
5. analytics。
6. policy admin。
7. audit logs。
8. hosted service mode。
9. usage / billing / quota。
10. security audit checklist 和第三方审计准备。

## 6. 推荐下一批落地优先级

如果只选最划算的一批，建议按这个顺序：

1. **文档和 examples 产品化**
   - [x] README quickstart
   - [x] Vue embedded example
   - [x] headless service example
   - [x] local-service docs / client example
2. **生态 connector**
   - [x] viem/wagmi connector
   - [x] EIP-6963 provider announce
   - [x] WalletConnect WalletKit PoC
3. **交易安全层**
   - confirmation UI 信息结构升级
   - transaction simulation adapter contract
   - approval/revoke dashboard
4. **chain/token registry 产品化**
   - [x] built-in chain registry
   - [x] token logo / price adapter primitives
   - [ ] token discovery / NFT / spam token 过滤
   - user custom chain CRUD 保持
   - token metadata detection + logo/price adapter
5. **policy engine v1**
   - per-dapp permission
   - spend limit
   - allowlist / denylist

## 7. 差异化定位建议

不建议直接复制 Privy / Dynamic / Magic 的 SaaS 模式。更适合的定位是：

```text
Local-first, self-hostable, embeddable EVM wallet service.
```

也就是：

- 不强依赖云服务。
- 宿主可以完全控制部署。
- secret 默认留在本地 service/vault。
- 可嵌入 Vue/前端/桌面产品。
- 可作为本地签名基础设施，服务 dApp、agent、桌面应用或企业内网系统。

这个方向与 hosted embedded wallet 形成差异：

| 方向 | Hosted embedded wallet | 本项目适合的方向 |
| --- | --- | --- |
| 私钥边界 | 云服务/MPC/TEE 托管或协管 | local vault / local-service 优先 |
| 接入方式 | SaaS dashboard + API key | package + local daemon + host adapter |
| 目标客户 | 需要最快上线的钱包登录 | 需要可控、自托管、本地签名边界的产品 |
| 商业卖点 | 快速 onboarding、多端、平台能力 | local-first、安全边界、可嵌入、可审计 |

## 8. 参考链接

- Privy Embedded Wallets: <https://docs.privy.io/wallets/overview/embedded>
- Dynamic Wallets Overview: <https://www.dynamic.xyz/docs/overview/wallets/overview>
- MetaMask Embedded Wallets: <https://docs.metamask.io/embedded-wallets/>
- MetaMask SDK / Connect: <https://docs.metamask.io/sdk/>
- Magic Embedded Wallets: <https://docs.magic.link/embedded-wallets/introduction>
- thirdweb In-App Wallet: <https://portal.thirdweb.com/react/v5/in-app-wallet/get-started>
- Coinbase CDP Non-Custodial Wallets: <https://docs.cdp.coinbase.com/wallets/non-custodial-wallets/overview>
- WalletConnect App SDK: <https://docs.walletconnect.network/app-sdk/overview>
- Reown AppKit Docs: <https://docs.reown.com/>
- RainbowKit Introduction: <https://rainbowkit.com/docs/introduction>
- Turnkey Embedded Wallets: <https://docs.turnkey.com/solutions/embedded-wallets/overview>
- Fireblocks Wallet-as-a-Service: <https://developers.fireblocks.com/docs/wallet-as-a-service>
- Safe SDK Overview: <https://docs.safe.global/sdk/overview>
- ZeroDev Docs: <https://docs.zerodev.app/>
- Rabby Wallet: <https://rabby.io/>
