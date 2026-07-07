import {
  createWalletConnectEip155Namespaces,
  createWalletConnectWalletKitPairingController,
  type Eip1193Provider
} from '@hd-wallet/connectors';

/**
 * Host apps install and initialize the real SDK themselves, for example:
 *
 *   import { Core } from '@walletconnect/core';
 *   import { WalletKit } from '@reown/walletkit';
 *   const walletKit = await WalletKit.init({ core: new Core({ projectId }), metadata });
 *
 * The HD Wallet package only needs the small WalletKit surface used below, so it does not force
 * @reown/walletkit into hosts that do not use WalletConnect.
 */
export async function createWalletKitController(input: {
  walletKit: Parameters<typeof createWalletConnectWalletKitPairingController>[0]['walletKit'];
  provider: Eip1193Provider;
}) {
  return createWalletConnectWalletKitPairingController({
    walletKit: input.walletKit,
    provider: input.provider,
    context: (event) => ({
      origin: `wc:${event.topic}`,
      name: 'WalletConnect session'
    }),
    buildNamespaces: async (proposal) => {
      const accounts = await input.provider.request<`0x${string}`[]>({ method: 'eth_accounts' });
      return createWalletConnectEip155Namespaces({
        proposal,
        accounts
      });
    }
  });
}
