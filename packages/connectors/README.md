# @hd-wallet/connectors

Connector adapters for HD Wallet Service Kit.

- `createHdWalletProvider` wraps `service.provider` as an EIP-1193 provider.
- `createHdWalletViemTransport` turns that provider into a viem custom transport.
- `announceEip6963Provider` announces that provider through EIP-6963 discovery.
- `createHdWalletWagmiConnector` builds a wagmi-compatible connector by accepting wagmi's `createConnector` function from the host app.
- `createHdWalletRainbowKitWallet` returns a RainbowKit custom wallet shape.
- `bridgeWalletConnectWalletKit` maps WalletConnect WalletKit `session_request` events to the same wallet-service provider.

The package does not own secrets and does not replace `wallet-service`; it only adapts the existing provider surface.

```ts
import { createWalletClient } from 'viem';
import { mainnet } from 'viem/chains';
import { createHdWalletProvider, createHdWalletViemTransport } from '@hd-wallet/connectors';
import { service } from './wallet';

const provider = createHdWalletProvider({ provider: service.provider });

export const walletClient = createWalletClient({
  chain: mainnet,
  transport: createHdWalletViemTransport(provider)
});
```
