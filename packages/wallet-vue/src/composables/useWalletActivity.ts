import { onMounted, onUnmounted, ref } from 'vue';
import type { WalletActivityListInput, WalletActivityRecord } from '@hd-wallet/shared';
import { useWalletService } from '../plugin';

export function useWalletActivity(initialFilter: WalletActivityListInput = {}) {
  const service = useWalletService();
  const filter = ref<WalletActivityListInput>(initialFilter);
  const records = ref<WalletActivityRecord[]>([]);
  let unsubscribe: (() => void) | null = null;

  async function refresh(input: WalletActivityListInput = filter.value) {
    filter.value = input;
    records.value = await service.activity.list(input);
    return records.value;
  }

  async function clear(input?: Parameters<typeof service.activity.clear>[0]) {
    const result = await service.activity.clear(input);
    await refresh();
    return result;
  }

  onMounted(() => {
    void refresh();
    unsubscribe = service.events.on('activityChanged', () => {
      void refresh();
    });
  });

  onUnmounted(() => {
    unsubscribe?.();
    unsubscribe = null;
  });

  return {
    service,
    filter,
    records,
    refresh,
    clear
  };
}
