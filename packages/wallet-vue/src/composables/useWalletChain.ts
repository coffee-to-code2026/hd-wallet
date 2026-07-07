import { onMounted, onUnmounted, ref } from 'vue';
import type { WalletBalanceResult, WalletChainInfo, WalletNativeTransferInput } from '@hd-wallet/shared';
import { useWalletService } from '../plugin';

export function useWalletChain() {
  const service = useWalletService();
  const balance = ref<WalletBalanceResult | null>(null);
  const chains = ref<WalletChainInfo[]>([]);
  const selectedChain = ref<WalletChainInfo | null>(null);
  let unsubscribe: (() => void) | null = null;

  async function refreshChains() {
    chains.value = await service.chain.listChains();
    selectedChain.value = await service.chain.selectedChain();
  }

  async function refreshBalance(input?: { accountId?: string; chainId?: number }) {
    balance.value = await service.chain.getBalance(input);
    return balance.value;
  }

  async function selectChain(input: { chainId: number }) {
    selectedChain.value = await service.chain.selectChain(input);
    await refreshChains();
    return selectedChain.value;
  }

  async function addChain(input: Parameters<typeof service.chain.addChain>[0]) {
    const chain = await service.chain.addChain(input);
    await refreshChains();
    return chain;
  }

  async function removeChain(input: Parameters<typeof service.chain.removeChain>[0]) {
    const result = await service.chain.removeChain(input);
    await refreshChains();
    return result;
  }

  async function transferNative(input: WalletNativeTransferInput) {
    const result = await service.chain.transferNative(input);
    await refreshBalance({
      ...(input.accountId ? { accountId: input.accountId } : {}),
      ...(input.chainId ? { chainId: input.chainId } : {})
    });
    return result;
  }

  onMounted(() => {
    void refreshChains();
    unsubscribe = service.events.on('chainChanged', (event) => {
      selectedChain.value = event.chain;
      void refreshChains();
    });
  });

  onUnmounted(() => {
    unsubscribe?.();
    unsubscribe = null;
  });

  return {
    service,
    balance,
    chains,
    selectedChain,
    refreshChains,
    refreshBalance,
    addChain,
    removeChain,
    selectChain,
    transferNative
  };
}
