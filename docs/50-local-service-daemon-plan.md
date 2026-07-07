# HD Wallet Local Service / Daemon 开发文档

## 1. 目标

把当前 `HD Wallet Service Kit` 从“宿主进程内 SDK”扩展成一个可启动的本地钱包服务，让不同 UI 项目可以通过 HTTP / WebSocket / IPC 接入同一个钱包能力。

目标形态：

```text
Host UI / Web UI / Electron Renderer / Tauri Frontend
  -> HTTP / WebSocket / IPC client
  -> Local Wallet Service / Daemon
  -> wallet-service
  -> wallet-core
  -> encrypted local vault
```

当前 `packages/wallet-core`、`packages/wallet-service`、`packages/wallet-vue` 继续保留；新增本地服务层只做协议、鉴权、进程生命周期、事件桥接，不重新实现钱包逻辑。

## 2. 非目标

- 不做公网服务。
- 不监听 `0.0.0.0`。
- 不让 UI 直接访问 mnemonic/private key/signer。
- 不绕过现有 approval / lockout / auto-lock。
- 不在 daemon 内置硬件设备 SDK、非 EVM 多链、云备份。

## 3. 建议仓库结构

```text
apps/local-service/
  package.json
  src/
    main.ts                 # daemon entry
    config.ts               # port/vault-dir/origin/token config
    server/
      http.ts               # HTTP JSON API
      ws.ts                 # event stream / approval stream
      auth.ts               # bearer token / pairing token
      errors.ts             # WalletError -> HTTP response
    routes/
      auth.ts
      accounts.ts
      sign.ts
      chain.ts
      tokens.ts
      activity.ts
      provider.ts
    wallet/
      service.ts            # createWalletService singleton
      adapters.ts           # FileStorageAdapter / viem clients / injected adapters
    client/
      types.ts              # optional generated client types
```

后续也可以抽成：

```text
packages/wallet-local-client/   # UI 项目使用的 HTTP/WS client SDK
```

## 4. 运行方式

开发：

```bash
yarn workspace @hd-wallet/local-service dev
```

生产：

```bash
hd-wallet-local-service \
  --host 127.0.0.1 \
  --port 37987 \
  --vault-dir ~/.hd-wallet-service \
  --allowed-origin http://127.0.0.1:5173
```

默认规则：

- host 固定默认 `127.0.0.1`。
- 如果传入非 loopback 地址直接拒绝启动。
- token 首次启动生成，写到 daemon config，UI 需要带 `Authorization: Bearer <token>`。
- dev 模式可以打印 pairing URL；生产模式不打印 secret。

## 5. 协议边界

### 5.1 HTTP JSON API

HTTP 用于 request/response：

```text
GET  /health
GET  /version

GET  /auth/state
POST /auth/setup
POST /auth/setup-from-mnemonic
POST /auth/unlock
POST /auth/unlock-secure
POST /auth/lock
POST /auth/change-password
POST /auth/reset
POST /auth/backup/peek
POST /auth/backup/confirm
POST /auth/secure/enable
POST /auth/secure/disable

GET  /accounts
GET  /accounts/selected
POST /accounts/select
POST /accounts/hd
POST /accounts/import-private-key
POST /accounts/watch
POST /accounts/hardware
POST /accounts/agent
PATCH /accounts/:accountId/name
PATCH /accounts/:accountId/hidden
DELETE /accounts/imported/:accountId
DELETE /accounts/watch/:accountId
DELETE /accounts/hardware/:accountId
DELETE /accounts/agent/:accountId
POST /accounts/export-private-key
POST /accounts/discover-hd
POST /accounts/recover-hd

POST /sign/message
POST /sign/typed-data
POST /sign/transaction

GET  /chains
GET  /chains/selected
POST /chains
POST /chains/select
POST /chains/balance
POST /chains/transfer-native

POST /tokens/balance
POST /tokens/transfer

GET  /activity
DELETE /activity

POST /provider/request
```

### 5.2 WebSocket events

WebSocket 用于实时事件：

```text
GET /events
```

事件直接桥接 `service.events`：

```ts
type LocalServiceEvent =
  | { type: 'wallet-event'; event: WalletServiceEvent }
  | { type: 'approval-request'; request: ApprovalRequest | null }
  | { type: 'service-status'; status: 'ready' | 'locked' | 'error' };
```

## 6. 安全设计

### 6.1 监听地址

必须只监听 loopback：

```text
127.0.0.1
::1
localhost
```

禁止默认监听：

```text
0.0.0.0
局域网 IP
公网 IP
```

### 6.2 本地 token

所有非 `/health` 请求必须带：

```http
Authorization: Bearer <local-token>
```

token 生成：

- 首次启动随机 32 bytes。
- 存在 daemon config 文件。
- config 文件权限尽量限制当前用户。

### 6.3 CORS

默认不允许任意网页 origin 调用：

- 默认 `Access-Control-Allow-Origin` 为空。
- 开发环境可指定 allowed origin。
- Electron/Tauri 可用 IPC 或自定义 scheme 避免开放浏览器 CORS。

### 6.4 签名审批

所有签名/交易仍走 `approvalRequester`：

- `/sign/*`
- `/chain/transfer-native`
- `/tokens/transfer`
- `/provider/request` 中的签名/交易方法

UI 可以通过 WebSocket 收到 approval request，再调用：

```text
POST /approvals/:id/approve
POST /approvals/:id/reject
```

### 6.5 Secret 返回限制

默认 HTTP API 不返回：

- raw vault
- mnemonic
- private key
- encrypted key blob
- signer object

例外：

- `/auth/backup/peek`：只在未确认备份时返回 mnemonic。
- `/accounts/export-private-key`：必须 fresh password。
- `/auth/change-password`：只接收 current/new password，返回 `{ ok: true }`，不会返回 secret。

## 7. Local service 初始化

```ts
import {
  createLocalApprovalController,
  createWalletService,
} from '@hd-wallet/wallet-service';
import { FileStorageAdapter } from '@hd-wallet/wallet-service/file-storage';

const approval = createLocalApprovalController();

const walletService = createWalletService({
  storage: new FileStorageAdapter({
    dir: config.vaultDir,
    name: 'wallet-vault',
  }),
  approvalRequester: approval,
  approvalTimeoutMs: 60_000,
  autoLockMinutes: config.autoLockMinutes,
  defaultChainId: config.defaultChainId,
  chainClients: config.chainClients,
  chainClientFactory: config.chainClientFactory,
  tokenClient: config.tokenClient,
  hardwareSigner: config.hardwareSigner,
  agentSigner: config.agentSigner,
  secureUnlockAdapter: config.secureUnlockAdapter,
  transactionRiskAnalyzer: config.transactionRiskAnalyzer,
});
```

## 8. UI client SDK

建议同步提供一个轻量 client，避免每个 UI 手写 fetch：

```ts
const client = createWalletLocalClient({
  baseUrl: 'http://127.0.0.1:37987',
  token,
});

await client.auth.unlock({ password });
const accounts = await client.accounts.list();
await client.sign.signMessage({ message: 'hello' });

client.events.on('accountsChanged', refresh);
```

client 包职责：

- HTTP 封装。
- WebSocket reconnect。
- WalletError 反序列化。
- 类型复用 `@hd-wallet/shared`。

## 9. 任务分配

### Phase 1：daemon 基础骨架

负责人：Backend / Service

任务：

1. 新建 `apps/local-service`。
2. 增加 CLI 参数：
   - `--host`
   - `--port`
   - `--vault-dir`
   - `--allowed-origin`
   - `--config`
3. 初始化 `createWalletService()` singleton。
4. 使用 `FileStorageAdapter` 落本地 vault。
5. 实现 `/health`、`/version`。
6. loopback host 校验。

验收：

```bash
yarn workspace @hd-wallet/local-service build
yarn workspace @hd-wallet/local-service dev
curl http://127.0.0.1:37987/health
```

### Phase 2：鉴权 / CORS / 错误映射

负责人：Security / Backend

任务：

1. 本地 token 生成和读取。
2. Bearer token middleware。
3. allowed origin CORS。
4. `WalletError` -> HTTP status mapping：
   - `LOCKED` -> 423
   - `BAD_PASSWORD` -> 401
   - `LOCKED_OUT` -> 429
   - `USER_REJECTED` -> 400
   - `APPROVAL_TIMEOUT` -> 408
   - 其他稳定错误 -> 400
5. 统一响应格式。

响应格式：

```ts
type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: WalletErrorCode; message: string; retryAfterMs?: number } };
```

验收：

- 没 token 的请求被拒绝。
- 错 token 被拒绝。
- loopback 以外 host 拒绝启动。
- WalletError 不泄露 stack / cause。

### Phase 3：Auth / Accounts API

负责人：Wallet Service

任务：

1. 暴露 auth routes。
2. 暴露 accounts routes。
3. 处理 `bigint` / `Hex` JSON 序列化。
4. 确保 public account 不含 secret 字段。
5. backup/export 维持 fresh password 规则。

验收：

- 创建、导入、解锁、锁定、reset 可用。
- HD/imported/watch/hardware/agent 账户 API 可用。
- 导出私钥必须 fresh password。

### Phase 4：Sign / Approval / Events

负责人：Wallet Service + Frontend

任务：

1. 暴露 `/sign/message`。
2. 暴露 `/sign/typed-data`。
3. 暴露 `/sign/transaction`。
4. 暴露 approval approve/reject routes。
5. WebSocket 推送 approval request。
6. WebSocket 推送 wallet events。

验收：

- UI 触发签名后收到 approval request。
- approve 后签名成功。
- reject 后返回 `USER_REJECTED`。
- timeout 后返回 `APPROVAL_TIMEOUT`。

### Phase 5：Chain / Token / Provider API

负责人：Wallet Service

任务：

1. 暴露 chain routes。
2. 暴露 token routes。
3. 暴露 `/provider/request`。
4. 支持 `wallet_switchEthereumChain`。
5. 支持 `wallet_addEthereumChain` + `chainClientFactory`。
6. 支持只读 RPC passthrough。

验收：

- balance、native transfer 可用。
- ERC20 balance / transfer 可用。
- provider request 和直接 service API 行为一致。

### Phase 6：Local client SDK

负责人：Frontend SDK

任务：

1. 新建 `packages/wallet-local-client`。
2. 封装 HTTP client。
3. 封装 WebSocket event client。
4. 复用 shared types。
5. 提供 Vue demo 接入示例。

验收：

```ts
const client = createWalletLocalClient({ baseUrl, token });
await client.auth.unlock({ password });
client.events.on('accountsChanged', handler);
```

### Phase 7：Demo UI 接入 local service

负责人：Frontend

任务：

1. demo 增加两种模式：
   - embedded mode：当前 SDK 直连
   - local-service mode：HTTP/WS client
2. UI 可配置 daemon URL/token。
3. approval modal 支持来自 WS 的 approval request。

验收：

- 不改 UI 业务流程即可切换接入模式。
- local service 模式下创建/解锁/签名/转账可用。

### Phase 8：测试和发布

负责人：QA / Release

任务：

1. daemon routes 单测。
2. auth middleware 单测。
3. error mapping 单测。
4. local client 单测。
5. smoke 脚本：
   - 启动 daemon。
   - health。
   - setup/unlock。
   - list accounts。
   - sign message approval。
6. 打包：
   - Node CLI binary。
   - 可选 Electron/Tauri sidecar。

验收：

```bash
yarn test
yarn typecheck
yarn workspace @hd-wallet/local-service build
yarn workspace @hd-wallet/local-service smoke
```

## 10. 推荐优先级

必须先做：

1. Phase 1 daemon skeleton。
2. Phase 2 token / loopback / error mapping。
3. Phase 3 auth/accounts。
4. Phase 4 signing approval。

随后做：

5. Chain/token/provider。
6. Local client SDK。
7. Demo 切换模式。

最后做：

8. 安装包、sidecar、更多平台适配。

## 11. 关键风险

| 风险 | 处理 |
| --- | --- |
| 任意网页调用本地钱包 | token + CORS + loopback only |
| 签名被静默触发 | 所有签名仍走 approval |
| secret 经 HTTP 泄露 | 默认不暴露 secret，backup/export 走显式接口 |
| daemon 长期解锁 | 复用 auto-lock |
| 多 UI 并发 approval | 复用 approval queue，WS 广播当前 request |
| bigint JSON 序列化 | 统一十进制字符串或 hex quantity |

## 12. 第一批最小可交付版本

MVP daemon 只需要：

- `apps/local-service`
- FileStorage vault
- bearer token
- `/auth/*`
- `/accounts/*`
- `/sign/message`
- `/events`
- approval approve/reject

先不做：

- token transfer
- provider passthrough
- local client SDK 完整封装
- 打包安装器

这样能最快证明“其他 UI 可以通过本地服务接钱包”的核心目标。
