# @hd-wallet/wallet-local-client

HTTP/SSE/WebSocket/IPC client for `@hd-wallet/local-service`.

```ts
import { createWalletLocalClient } from '@hd-wallet/wallet-local-client';

const client = createWalletLocalClient({
  baseUrl: 'http://127.0.0.1:37987',
  token: '<local-service-token>',
  eventTransport: 'websocket'
});

await client.auth.unlock({ password: 'password123' });
const accounts = await client.accounts.listAccounts();
const stop = client.events.subscribe(console.log);
```

## Pairing and token rotation

```ts
const pairing = await client.local.pairingInfo();
const rotated = await client.local.rotateToken();
```

`rotateToken()` updates the in-memory client token for subsequent calls.

## IPC bridge

```ts
import { createWalletLocalClient, createWalletLocalIpcFetch } from '@hd-wallet/wallet-local-client';

const ipcFetch = createWalletLocalIpcFetch({
  request: (request) => window.walletIpc.request(request)
});

const client = createWalletLocalClient({
  baseUrl: 'http://ipc.local',
  token: 'ipc',
  fetch: ipcFetch,
  autoConnectEvents: false
});
```

See `docs/60-local-service-integration.md` and `docs/61-wallet-local-client-api.md`.
