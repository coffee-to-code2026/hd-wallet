import {
  IndexedDbStorageAdapter,
  createLocalApprovalController,
  createWalletService
} from '@hd-wallet/wallet-service';

export const approval = createLocalApprovalController();

export const service = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'example-vue-wallet' }),
  approvalRequester: approval,
  approvalTimeoutMs: 60_000,
  autoLockMinutes: 15
});
