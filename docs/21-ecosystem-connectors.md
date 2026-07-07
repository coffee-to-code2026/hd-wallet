# Ecosystem Connectors

`@hd-wallet/connectors` adapts the existing `wallet-service.provider` surface. It does not own keys and does not replace the service.

## EIP-1193 provider

```ts
import { createHdWalletProvider } from '@hd-wallet/connectors';
import { service } from './wallet';

export const provider = createHdWalletProvider({
  provider: service.provider,
  context: () => ({ origin: location.origin, name: document.title })
});
```

## EIP-6963 announcement

```ts
import { announceEip6963Provider } from '@hd-wallet/connectors';
import { provider } from './provider';

const dispose = announceEip6963Provider({
  provider,
  info: {
    name: 'My Product Wallet',
    rdns: 'com.example.wallet'
  }
});
```

The announcement uses the standard `eip6963:announceProvider` and `eip6963:requestProvider` event flow.

## viem custom transport

Use the same EIP-1193 provider with viem's `createWalletClient`:

```ts
import { createWalletClient } from 'viem';
import { mainnet } from 'viem/chains';
import { createHdWalletViemTransport } from '@hd-wallet/connectors';
import { provider } from './provider';

export const walletClient = createWalletClient({
  chain: mainnet,
  transport: createHdWalletViemTransport({
    provider,
    config: { key: 'my-product-wallet', name: 'My Product Wallet' }
  })
});
```

The transport delegates `eth_accounts`, `personal_sign`, `eth_signTypedData_v4`, `eth_sendTransaction`, and read-only passthrough methods to wallet-service, so approval/risk/policy behavior remains centralized.

## wagmi connector

The package does not force a wagmi dependency into non-wagmi hosts. Pass wagmi's `createConnector` from the host app:

```ts
import { createConnector } from '@wagmi/core';
import { createHdWalletWagmiConnector } from '@hd-wallet/connectors';
import { provider } from './provider';

export const hdWalletConnector = createHdWalletWagmiConnector(createConnector, {
  provider,
  id: 'myHdWallet',
  name: 'My HD Wallet'
});
```

## RainbowKit custom wallet

```ts
import { createConnector } from 'wagmi';
import { createHdWalletRainbowKitWallet } from '@hd-wallet/connectors';
import { provider } from './provider';

export const hdWallet = createHdWalletRainbowKitWallet({
  provider,
  id: 'myHdWallet',
  name: 'My HD Wallet'
});

// In RainbowKit custom wallet setup:
const wallet = hdWallet.createConnector(createConnector);
```

## WalletConnect WalletKit bridge

WalletConnect dependencies stay in the host app. The bridge maps WalletKit `session_request` events to the same EIP-1193 provider.

```ts
import { bridgeWalletConnectWalletKit } from '@hd-wallet/connectors';
import { provider } from './provider';

const dispose = bridgeWalletConnectWalletKit({
  walletKit,
  provider,
  context: (event) => ({
    origin: `wc:${event.topic}`,
    name: 'WalletConnect session'
  })
});
```

This preserves the same wallet-service approval, risk, policy, signing, and activity pipeline.

## WalletConnect pairing controller + Vue UI

The package also exposes a small controller contract for pairing/session UI. It does not bind the real WalletConnect SDK; host apps can adapt WalletKit directly, while the demo uses an in-memory controller.

### Real WalletKit adapter example

See `examples/connectors/walletconnect-walletkit.ts` for a host-side adapter around the real `@reown/walletkit` SDK.

```ts
import { WalletKit } from '@reown/walletkit';
import { Core } from '@walletconnect/core';
import {
  createWalletConnectWalletKitPairingController,
  createWalletConnectEip155Namespaces
} from '@hd-wallet/connectors';
import { provider } from './provider';

const walletKit = await WalletKit.init({
  core: new Core({ projectId }),
  metadata
});

export const walletConnectController = createWalletConnectWalletKitPairingController({
  walletKit,
  provider,
  context: (event) => ({ origin: `wc:${event.topic}`, name: 'WalletConnect session' }),
  buildNamespaces: async (proposal) => createWalletConnectEip155Namespaces({
    proposal,
    accounts: await provider.request({ method: 'eth_accounts' })
  })
});
```

The adapter listens to `session_proposal`, `session_request`, and `session_delete`. `session_request` is forwarded into the same EIP-1193 provider, so approval, risk, policy, signing, and encrypted activity stay inside wallet-service.

### Memory controller for demos/tests

```ts
import { createMemoryWalletConnectPairingController } from '@hd-wallet/connectors';

export const walletConnectController = createMemoryWalletConnectPairingController({
  defaultChains: ['eip155:1', 'eip155:97'],
  defaultMethods: ['eth_sendTransaction', 'personal_sign', 'eth_signTypedData_v4']
});
```

```vue
<script setup lang="ts">
import { WalletConnectPanel } from '@hd-wallet/wallet-vue';
import { walletConnectController } from './wallet';
</script>

<template>
  <WalletConnectPanel :controller="walletConnectController" />
</template>
```

The UI covers:

- pairing URI input
- pending proposal review
- approve / reject
- active session list
- disconnect
- request history surface for WalletKit adapters
