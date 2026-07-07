import { IndexedDbStorageAdapter, createWalletService } from '@hd-wallet/wallet-service';

export const service = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'example-headless-wallet' })
});

export async function unlockAndSign(password: string) {
  await service.auth.unlock({ password });
  const account = await service.accounts.selectedAccount();
  if (!account) throw new Error('No selected account');
  return service.sign.signMessage({ accountId: account.id, message: 'hello from headless host' });
}

export function changeWalletPassword(currentPassword: string, newPassword: string) {
  return service.auth.changePassword({ currentPassword, newPassword });
}
