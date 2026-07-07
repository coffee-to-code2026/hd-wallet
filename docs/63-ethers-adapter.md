# ethers Adapter Integration

`@hd-wallet/ethers-adapter` lets a host UI use ethers v6 while the wallet account, vault, approval, and signing boundary stays inside the HD Wallet local-service daemon.

Use this when the host already has ethers-based dApp code and only needs a provider/signer surface.

## Package shape

```bash
yarn add @hd-wallet/ethers-adapter @hd-wallet/wallet-local-client ethers
```

Exports:

```ts
import {
  createHdWalletEip1193Provider,
  createHdWalletEthersProvider,
  createHdWalletJsonRpcProvider,
  createHdWalletJsonRpcUrl,
  type HdWalletEip1193Provider,
  type HdWalletEthersProviderOptions
} from '@hd-wallet/ethers-adapter';
```

## Start local-service

```bash
hd-wallet-local-service \
  --host 127.0.0.1 \
  --port 37987 \
  --vault-dir ~/.hd-wallet-service \
  --allowed-origin http://127.0.0.1:5173
```

Copy either the printed local token or the printed pairing URI.

## Use as ethers provider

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

The adapter internally forwards ethers requests to:

```http
POST /provider/request
Authorization: Bearer <local-token>
```

with an EIP-1193 request body:

```json
{ "method": "eth_chainId", "params": [] }
```

## Use as standard JSON-RPC provider

The local-service daemon also exposes a raw JSON-RPC 2.0 endpoint:

```text
POST http://127.0.0.1:37987/rpc
Authorization: Bearer <local-token>
```

For the shortest ethers form, use the query-token URL helper:

```ts
import { JsonRpcProvider } from 'ethers';
import { createHdWalletJsonRpcUrl } from '@hd-wallet/ethers-adapter';

const provider = new JsonRpcProvider(createHdWalletJsonRpcUrl({
  baseUrl: 'http://127.0.0.1:37987',
  token: '<local-token>'
}));

const chainId = await provider.send('eth_chainId', []);
const signer = await provider.getSigner();
```

If you prefer keeping the token in an Authorization header, use the provider helper:

```ts
import { createHdWalletJsonRpcProvider } from '@hd-wallet/ethers-adapter';

const provider = createHdWalletJsonRpcProvider({
  baseUrl: 'http://127.0.0.1:37987',
  token: '<local-token>'
});
```

The `/rpc` endpoint accepts single JSON-RPC requests and batches, and forwards methods to the same wallet-service provider implementation used by the EIP-1193 adapter.

## Use as EIP-1193 provider

```ts
import { createHdWalletEip1193Provider } from '@hd-wallet/ethers-adapter';

const eip1193 = createHdWalletEip1193Provider({
  baseUrl: 'http://127.0.0.1:37987',
  token: '<local-token>',
  eventTransport: 'websocket'
});

const chainId = await eip1193.request<string>({ method: 'eth_chainId' });
const accounts = await eip1193.request<string[]>({ method: 'eth_accounts' });

const offAccounts = (accounts: unknown) => console.log('accountsChanged', accounts);
eip1193.on('accountsChanged', offAccounts);
eip1193.removeListener('accountsChanged', offAccounts);
```

Supported provider events are forwarded from local-service events:

- `accountsChanged`
- `chainChanged`

## Reuse an existing local client

```ts
import { createWalletLocalClient } from '@hd-wallet/wallet-local-client';
import { createHdWalletEthersProvider } from '@hd-wallet/ethers-adapter';

const wallet = createWalletLocalClient({
  baseUrl: 'http://127.0.0.1:37987',
  token: '<local-token>',
  eventTransport: 'websocket'
});

const provider = createHdWalletEthersProvider(wallet);
```

This is useful when the same UI also needs full wallet-service APIs such as account management, backup, token rotation, activity history, or approvals.

## Boundary

The ethers adapter is intentionally thin:

- It does not read or write the vault file.
- It does not expose mnemonic, private keys, signer objects, or encrypted blobs.
- It only forwards EIP-1193 JSON-RPC-style requests and provider events through `wallet-local-client`.
- Account setup/unlock/approval UI still belongs to the host, `@hd-wallet/wallet-vue`, or direct `wallet-local-client` APIs.

## When ethers is enough vs when SDK is needed

Use ethers adapter for:

- `new JsonRpcProvider(createHdWalletJsonRpcUrl(...))`
- `createHdWalletJsonRpcProvider(...)`
- `provider.send(...)`
- `provider.getSigner()`
- `signer.getAddress()`
- `signer.signMessage(...)`
- `signer.signTypedData(...)`
- `signer.sendTransaction(...)`
- chain/account provider events

Use `@hd-wallet/wallet-local-client` directly for wallet-management capabilities:

- setup / restore / unlock / lock / reset
- backup phrase flow
- create / import / hide / rename / remove accounts
- export private key with fresh password
- daemon token rotation and pairing
- approvals queue
- chain/token config persistence
- activity list
