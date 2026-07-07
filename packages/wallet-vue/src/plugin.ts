import type { App, InjectionKey } from 'vue';
import { inject } from 'vue';
import type { WalletService } from '@hd-wallet/shared';

export const WalletServiceKey: InjectionKey<WalletService> = Symbol('HD Wallet Service');

export function createHdWalletPlugin(options: { service: WalletService }) {
  return {
    install(app: App) {
      app.provide(WalletServiceKey, options.service);
    }
  };
}

export function useWalletService(): WalletService {
  const service = inject(WalletServiceKey);
  if (!service) throw new Error('HD wallet service is not provided. Call app.use(createHdWalletPlugin({ service })).');
  return service;
}
