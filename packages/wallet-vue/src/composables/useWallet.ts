import { onMounted, onUnmounted, ref } from 'vue';
import type { PublicAccount } from '@hd-wallet/shared';
import { useWalletService } from '../plugin';

export function useWallet() {
  const service = useWalletService();
  const accounts = ref<PublicAccount[]>([]);
  const selected = ref<PublicAccount | null>(null);
  const initialized = ref(false);
  const unlocked = ref(false);
  const backedUp = ref(false);
  let unsubscribe: (() => void) | null = null;
  let refreshQueued = false;

  async function refresh() {
    initialized.value = await service.auth.isInitialized();
    unlocked.value = await service.auth.isUnlocked();
    backedUp.value = await service.auth.isBackedUp();
    if (unlocked.value) {
      accounts.value = await service.accounts.listAccounts();
      selected.value = await service.accounts.selectedAccount();
    } else {
      accounts.value = [];
      selected.value = null;
    }
  }

  function scheduleRefresh() {
    if (refreshQueued) return;
    refreshQueued = true;
    queueMicrotask(() => {
      refreshQueued = false;
      void refresh();
    });
  }

  onMounted(() => {
    void refresh();
    unsubscribe = service.events.subscribe(scheduleRefresh);
  });

  onUnmounted(() => {
    unsubscribe?.();
    unsubscribe = null;
  });

  return { service, accounts, selected, initialized, unlocked, backedUp, refresh };
}
