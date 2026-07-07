import { createWalletClient } from 'viem';
import { mainnet } from 'viem/chains';
import { createHdWalletViemTransport } from '@hd-wallet/connectors';
import { provider } from './provider';

export const walletClient = createWalletClient({
  chain: mainnet,
  transport: createHdWalletViemTransport({
    provider,
    config: { key: 'example-hd-wallet', name: 'Example HD Wallet' }
  })
});

export async function requestAccounts() {
  return walletClient.requestAddresses();
}
