# @hd-wallet/ethers-adapter

ethers v6 adapter for the HD Wallet local-service daemon.

Use this package when a host UI already speaks ethers and wants the wallet backend to stay in the local-service process.

## Install

```bash
yarn add @hd-wallet/ethers-adapter @hd-wallet/wallet-local-client ethers
```

## EIP-1193 provider

```ts
import { createHdWalletEip1193Provider } from '@hd-wallet/ethers-adapter';

const provider = createHdWalletEip1193Provider({
  baseUrl: 'http://127.0.0.1:37987',
  token: '<local-token>',
  eventTransport: 'websocket'
});

const chainId = await provider.request<string>({ method: 'eth_chainId' });
const accounts = await provider.request<string[]>({ method: 'eth_accounts' });

provider.on('accountsChanged', (accounts) => console.log(accounts));
provider.on('chainChanged', (chainId) => console.log(chainId));
```

## ethers BrowserProvider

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

`createHdWalletEthersProvider` wraps the daemon's EIP-1193-style `/provider/request` API with ethers v6 `BrowserProvider`. It does not expose vault files, mnemonic, private keys, or signer internals to the host UI.

If you already created a local client, reuse it:

```ts
import { createWalletLocalClient } from '@hd-wallet/wallet-local-client';
import { createHdWalletEthersProvider } from '@hd-wallet/ethers-adapter';

const wallet = createWalletLocalClient({ baseUrl, token });
const ethersProvider = createHdWalletEthersProvider(wallet);
```


## Standard JSON-RPC provider

The local-service daemon also exposes `POST /rpc` for ethers `JsonRpcProvider`.

```ts
import { JsonRpcProvider } from 'ethers';
import { createHdWalletJsonRpcProvider, createHdWalletJsonRpcUrl } from '@hd-wallet/ethers-adapter';

const providerA = new JsonRpcProvider(createHdWalletJsonRpcUrl({
  baseUrl: 'http://127.0.0.1:37987',
  token: '<local-token>'
}));

const providerB = createHdWalletJsonRpcProvider({
  baseUrl: 'http://127.0.0.1:37987',
  token: '<local-token>'
});
```

`providerA` puts the token in the loopback URL. `providerB` keeps the token in the `Authorization` header through ethers `FetchRequest`.
