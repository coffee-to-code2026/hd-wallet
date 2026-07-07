import { announceEip6963Provider, createHdWalletProvider } from '@hd-wallet/connectors';
import { service } from '../headless-service/wallet';

export const provider = createHdWalletProvider({
  provider: service.provider,
  context: () => ({ origin: location.origin, name: document.title })
});

export const disposeEip6963 = announceEip6963Provider({ provider });
