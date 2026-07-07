# Local Service Integration Guide

This project can now run in three forms:

1. embedded SDK: host imports `@hd-wallet/wallet-service` directly
2. Vue plugin: host mounts `@hd-wallet/wallet-vue`
3. local service / daemon: host UI connects to `hd-wallet-local-service` over loopback HTTP + SSE/WebSocket or an IPC bridge

The daemon never exposes raw vault data, signer objects, private keys, or mnemonic except the explicit backup/export routes that already require the wallet service rules.

## Dev shortcut

For local development in this repo, use:

```bash
yarn dev       # local-service + demo frontend
yarn dev:local # local-service only
```

This uses:

```text
baseUrl: http://127.0.0.1:37987
token: wozijidetoken
chain: BSC Testnet (chainId 97, eth_chainId 0x61)
vaultDir: _workspace/local-service/vault
config: _workspace/local-service/local-service.json
allowedOrigins: http://127.0.0.1:5173, http://localhost:5173
approvalUiUrl: http://localhost:5173/
```

So ethers can connect directly with:

```ts
import { JsonRpcProvider } from 'ethers';

const provider = new JsonRpcProvider(
  'http://127.0.0.1:37987/rpc?token=wozijidetoken'
);
```

## Start the daemon

```bash
yarn workspace @hd-wallet/local-service build
node apps/local-service/dist/index.js \
  --host 127.0.0.1 \
  --port 37987 \
  --vault-dir ~/.hd-wallet-service \
  --allowed-origin http://127.0.0.1:5173
```

Installed package shape:

```bash
hd-wallet-local-service --port 37987 --vault-dir ~/.hd-wallet-service
```

Supported CLI options:

```text
--host <host>                 loopback only: 127.x.x.x / localhost / ::1
--port <port>                 default 37987
--vault-dir <path>            vault + daemon config directory
--allowed-origin <origin>     repeatable CORS allowlist entry
--config <path>               daemon config JSON file
--token <token>               local bearer token
--chains <json>               JSON array of RPC chain configs
--default-chain-id <id>       selected chain at startup
--approval-ui-url <url>       browser UI URL to open when an approval is created
--auto-open-approval-ui       enable approval UI auto-open
--no-auto-open-approval-ui    disable approval UI auto-open
--help
```

## Config file

Default path:

```text
_workspace/local-service/local-service.json
```

Example:

```json
{
  "token": "local_token_...",
  "allowedOrigins": ["http://127.0.0.1:5173"],
  "approvalUiUrl": "http://localhost:5173/",
  "autoOpenApprovalUi": true,
  "chains": [
    {
      "chainId": 97,
      "name": "BSC Testnet",
      "rpcUrl": "https://data-seed-prebsc-1-s1.bnbchain.org:8545",
      "nativeCurrency": { "name": "BNB", "symbol": "tBNB", "decimals": 18 }
    }
  ]
}
```

When `approvalUiUrl` is set, `autoOpenApprovalUi` defaults to `true`. Signing requests such as
`personal_sign`, `eth_signTypedData_v4`, and `eth_sendTransaction` will ask the OS default browser to
open that URL, where the Vue approval modal can subscribe to `/events` or read `/approvals/current`.

Runtime `POST /chains` and `POST /config/allowed-origins` persist back to this config file. Read current daemon config with `GET /config`.

`POST /chains` validates the RPC endpoint with `eth_chainId` before adding the chain to runtime or writing the config file. If the endpoint is unreachable or returns a different Chain ID, the request fails and the daemon config remains unchanged.

## Pairing

In dev mode the daemon prints:

```text
Local token (...): <token>
Pairing URI: hd-wallet://pair?baseUrl=http%3A%2F%2F127.0.0.1%3A37987&token=<token>
```

Programmatic endpoints:

```http
GET  /auth/pairing-info
POST /auth/token/rotate
```

`/auth/token/rotate` returns the new token. The old token is invalid after rotation.

## HTTP shape

All non-public routes require:

```http
Authorization: Bearer <local-token>
```

Response envelope:

```ts
type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: WalletErrorCode; message: string; retryAfterMs?: number } };
```

Public routes:

```text
GET /health
GET /version
```

## Events

SSE:

```http
GET /events
Authorization: Bearer <local-token>
Accept: text/event-stream
```

WebSocket:

```text
ws://127.0.0.1:37987/events?token=<local-token>
```

Event envelopes:

```ts
type LocalServiceEvent =
  | { type: 'wallet-event'; event: WalletServiceEvent }
  | { type: 'approval-request'; request: ApprovalRequest | null }
  | { type: 'service-status'; status: 'ready' | 'locked' | 'error' };
```

## Example with client SDK

```ts
import { createWalletLocalClient } from '@hd-wallet/wallet-local-client';

const wallet = createWalletLocalClient({
  baseUrl: 'http://127.0.0.1:37987',
  token: '<local-token>',
  eventTransport: 'websocket',
  eventReconnectMs: 1000
});

wallet.events.subscribe((event) => console.log(event));
wallet.approvals.subscribe((request) => console.log('approval', request));

await wallet.auth.unlock({ password: 'password123' });
const accounts = await wallet.accounts.listAccounts();
const signature = await wallet.sign.signMessage({ message: 'hello' });
```


## Standard JSON-RPC endpoint for ethers `JsonRpcProvider`

The daemon exposes a raw JSON-RPC endpoint in addition to the enveloped SDK API:

```text
POST /rpc
Authorization: Bearer <local-token>
```

For direct ethers usage without custom headers, pass the token in the local loopback URL:

```ts
import { JsonRpcProvider } from 'ethers';

const provider = new JsonRpcProvider(
  'http://127.0.0.1:37987/rpc?token=<local-token>'
);

const chainId = await provider.send('eth_chainId', []);
const signer = await provider.getSigner();
```

The URL form is intended for loopback/local IPC-style use. Browser hosts should still restrict daemon CORS with `--allowed-origin`.

## Example with ethers v6

If the host already uses ethers, install `@hd-wallet/ethers-adapter`. You can either use the raw `/rpc` endpoint above or wrap the daemon provider endpoint as an ethers `BrowserProvider`:

```ts
import { createHdWalletEthersProvider } from '@hd-wallet/ethers-adapter';

const provider = createHdWalletEthersProvider({
  baseUrl: 'http://127.0.0.1:37987',
  token: '<local-token>',
  eventTransport: 'websocket'
});

const signer = await provider.getSigner();
const address = await signer.getAddress();
const signature = await signer.signMessage('hello');
```

For a raw EIP-1193 surface:

```ts
import { createHdWalletEip1193Provider } from '@hd-wallet/ethers-adapter';

const eip1193 = createHdWalletEip1193Provider({ baseUrl, token });
const chainId = await eip1193.request<string>({ method: 'eth_chainId' });
```

See `docs/63-ethers-adapter.md` for the full adapter contract and boundary.

## IPC bridge

Electron/Tauri hosts can expose an IPC request function and reuse the same client API:

```ts
import { createWalletLocalClient, createWalletLocalIpcFetch } from '@hd-wallet/wallet-local-client';

const ipcFetch = createWalletLocalIpcFetch({
  request: (request) => window.walletIpc.request(request)
});

const wallet = createWalletLocalClient({
  baseUrl: 'http://ipc.local',
  token: 'ipc',
  fetch: ipcFetch,
  autoConnectEvents: false
});
```

In this IPC shape the transport is responsible for enforcing the same local trust boundary as the daemon process.
