import { onMounted, onUnmounted, ref, watch } from 'vue';
import type { PublicAccount, WalletService } from '@hd-wallet/shared';
import { useWalletService } from '../plugin';

export function useWalletAccounts(options: { includeHidden?: boolean } = {}) {
  const service = useWalletService();
  const includeHidden = ref(options.includeHidden ?? false);
  const accounts = ref<PublicAccount[]>([]);
  const selected = ref<PublicAccount | null>(null);
  const unlocked = ref(false);
  let unsubscribe: (() => void) | null = null;
  let refreshQueued = false;

  async function refresh() {
    unlocked.value = await service.auth.isUnlocked();
    if (!unlocked.value) {
      accounts.value = [];
      selected.value = null;
      return;
    }

    accounts.value = await service.accounts.listAccounts({ includeHidden: includeHidden.value });
    selected.value = await service.accounts.selectedAccount();
  }

  function scheduleRefresh() {
    if (refreshQueued) return;
    refreshQueued = true;
    queueMicrotask(() => {
      refreshQueued = false;
      void refresh();
    });
  }

  async function selectAccount(input: Parameters<WalletService['accounts']['selectAccount']>[0]) {
    const account = await service.accounts.selectAccount(input);
    await refresh();
    return account;
  }

  async function createHdAccount(input?: Parameters<WalletService['accounts']['createHdAccount']>[0]) {
    const account = await service.accounts.createHdAccount(input);
    await refresh();
    return account;
  }

  async function importPrivateKey(input: Parameters<WalletService['accounts']['importPrivateKey']>[0]) {
    const account = await service.accounts.importPrivateKey(input);
    await refresh();
    return account;
  }

  async function addWatchAccount(input: Parameters<WalletService['accounts']['addWatchAccount']>[0]) {
    const account = await service.accounts.addWatchAccount(input);
    await refresh();
    return account;
  }

  async function addHardwareAccount(input: Parameters<WalletService['accounts']['addHardwareAccount']>[0]) {
    const account = await service.accounts.addHardwareAccount(input);
    await refresh();
    return account;
  }

  async function addAgentAccount(input: Parameters<WalletService['accounts']['addAgentAccount']>[0]) {
    const account = await service.accounts.addAgentAccount(input);
    await refresh();
    return account;
  }

  async function renameAccount(input: Parameters<WalletService['accounts']['renameAccount']>[0]) {
    const account = await service.accounts.renameAccount(input);
    await refresh();
    return account;
  }

  async function hideAccount(input: Parameters<WalletService['accounts']['hideAccount']>[0]) {
    const account = await service.accounts.hideAccount(input);
    await refresh();
    return account;
  }

  async function removeImportedAccount(input: Parameters<WalletService['accounts']['removeImportedAccount']>[0]) {
    const result = await service.accounts.removeImportedAccount(input);
    await refresh();
    return result;
  }

  async function removeWatchAccount(input: Parameters<WalletService['accounts']['removeWatchAccount']>[0]) {
    const result = await service.accounts.removeWatchAccount(input);
    await refresh();
    return result;
  }

  async function removeHardwareAccount(input: Parameters<WalletService['accounts']['removeHardwareAccount']>[0]) {
    const result = await service.accounts.removeHardwareAccount(input);
    await refresh();
    return result;
  }

  async function removeAgentAccount(input: Parameters<WalletService['accounts']['removeAgentAccount']>[0]) {
    const result = await service.accounts.removeAgentAccount(input);
    await refresh();
    return result;
  }

  async function recoverHdAccounts(input: Parameters<WalletService['accounts']['recoverHdAccounts']>[0]) {
    const recovered = await service.accounts.recoverHdAccounts(input);
    await refresh();
    return recovered;
  }

  onMounted(() => {
    void refresh();
    unsubscribe = service.events.subscribe(scheduleRefresh);
  });

  onUnmounted(() => {
    unsubscribe?.();
    unsubscribe = null;
  });

  watch(includeHidden, () => {
    scheduleRefresh();
  });

  return {
    service,
    includeHidden,
    accounts,
    selected,
    unlocked,
    refresh,
    selectAccount,
    createHdAccount,
    discoverHdAccounts: service.accounts.discoverHdAccounts,
    recoverHdAccounts,
    importPrivateKey,
    addWatchAccount,
    addHardwareAccount,
    addAgentAccount,
    renameAccount,
    hideAccount,
    removeImportedAccount,
    removeWatchAccount,
    removeHardwareAccount,
    removeAgentAccount,
    exportPrivateKey: service.accounts.exportPrivateKey
  };
}
