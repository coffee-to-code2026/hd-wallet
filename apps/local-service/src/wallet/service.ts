import { createLocalApprovalController, createSerializablePolicyEngine, createWalletService, type CreateWalletServiceOptions } from '@hd-wallet/wallet-service';
import { FileStorageAdapter } from '@hd-wallet/wallet-service/file-storage';
import type { WalletApprovalController, WalletChainInfo, WalletService } from '@hd-wallet/shared';
import type { LocalServiceConfig } from '../config';
import { createLocalViemAdapters } from './adapters';

export type LocalWalletRuntime = {
  service: WalletService;
  approval: WalletApprovalController;
  createChainConfig(input: WalletChainInfo): Parameters<WalletService['chain']['addChain']>[0];
  validateChainRpc(input: WalletChainInfo): Promise<{ chainId: number }>;
};

export function createLocalWalletRuntime(
  config: Pick<LocalServiceConfig, 'vaultDir' | 'autoLockMinutes' | 'approvalTimeoutMs' | 'defaultChainId' | 'chains' | 'policy'>,
  options: Omit<
    CreateWalletServiceOptions,
    'storage' | 'approvalRequester' | 'autoLockMinutes' | 'approvalTimeoutMs' | 'defaultChainId' | 'chainClients' | 'chainClientFactory' | 'tokenClient'
  > = {}
): LocalWalletRuntime {
  const approval = createLocalApprovalController();
  const viemAdapters = createLocalViemAdapters(config.chains);
  const service = createWalletService({
    ...options,
    storage: new FileStorageAdapter({ dir: config.vaultDir, name: 'wallet-vault' }),
    approvalRequester: approval,
    autoLockMinutes: config.autoLockMinutes,
    approvalTimeoutMs: config.approvalTimeoutMs,
    defaultChainId: config.defaultChainId,
    chainClients: viemAdapters.chainClients,
    chainClientFactory: viemAdapters.chainClientFactory,
    tokenClient: viemAdapters.tokenClient,
    policyEngine: async (input) => {
      const localDecision = await createSerializablePolicyEngine(() => config.policy)(input);
      return localDecision ?? options.policyEngine?.(input);
    }
  });

  return {
    service,
    approval,
    createChainConfig: viemAdapters.createChainConfig,
    validateChainRpc: viemAdapters.validateChainRpc
  };
}
