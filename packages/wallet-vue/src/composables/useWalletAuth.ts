import { onMounted, onUnmounted, ref } from 'vue';
import type { WalletService } from '@hd-wallet/shared';
import { useWalletService } from '../plugin';

type SetupInput = Parameters<WalletService['auth']['setup']>[0];
type SetupFromMnemonicInput = Parameters<WalletService['auth']['setupFromMnemonic']>[0];
type UnlockInput = Parameters<WalletService['auth']['unlock']>[0];
type ChangePasswordInput = Parameters<WalletService['auth']['changePassword']>[0];
type ResetDeviceInput = Parameters<WalletService['auth']['resetDevice']>[0];
type EnableSecureUnlockInput = Parameters<WalletService['auth']['enableSecureUnlock']>[0];

export function useWalletAuth() {
  const service = useWalletService();
  const initialized = ref(false);
  const unlocked = ref(false);
  const backedUp = ref(false);
  const secureUnlockEnabled = ref(false);
  let unsubscribe: (() => void) | null = null;
  let refreshQueued = false;

  async function refresh() {
    initialized.value = await service.auth.isInitialized();
    unlocked.value = await service.auth.isUnlocked();
    backedUp.value = await service.auth.isBackedUp();
    secureUnlockEnabled.value = await service.auth.isSecureUnlockEnabled();
  }

  function scheduleRefresh() {
    if (refreshQueued) return;
    refreshQueued = true;
    queueMicrotask(() => {
      refreshQueued = false;
      void refresh();
    });
  }

  async function setup(input: SetupInput) {
    const result = await service.auth.setup(input);
    await refresh();
    return result;
  }

  async function setupFromMnemonic(input: SetupFromMnemonicInput) {
    const result = await service.auth.setupFromMnemonic(input);
    await refresh();
    return result;
  }

  async function unlock(input: UnlockInput) {
    const result = await service.auth.unlock(input);
    await refresh();
    return result;
  }

  async function unlockWithSecureUnlock() {
    const result = await service.auth.unlockWithSecureUnlock();
    await refresh();
    return result;
  }

  async function enableSecureUnlock(input: EnableSecureUnlockInput) {
    const result = await service.auth.enableSecureUnlock(input);
    await refresh();
    return result;
  }

  async function disableSecureUnlock() {
    const result = await service.auth.disableSecureUnlock();
    await refresh();
    return result;
  }

  async function lock() {
    const result = await service.auth.lock();
    await refresh();
    return result;
  }

  async function changePassword(input: ChangePasswordInput) {
    const result = await service.auth.changePassword(input);
    await refresh();
    return result;
  }

  async function resetDevice(input: ResetDeviceInput) {
    const result = await service.auth.resetDevice(input);
    await refresh();
    return result;
  }

  async function confirmBackup(input?: Parameters<WalletService['auth']['confirmBackup']>[0]) {
    const result = await service.auth.confirmBackup(input);
    await refresh();
    return result;
  }

  onMounted(() => {
    void refresh();
    unsubscribe = service.events.subscribe(scheduleRefresh);
  });

  onUnmounted(() => {
    unsubscribe?.();
    unsubscribe = null;
  });

  return {
    service,
    initialized,
    unlocked,
    backedUp,
    secureUnlockEnabled,
    refresh,
    setup,
    setupFromMnemonic,
    unlock,
    unlockWithSecureUnlock,
    enableSecureUnlock,
    disableSecureUnlock,
    lock,
    changePassword,
    resetDevice,
    confirmBackup,
    peekMnemonicForBackup: service.auth.peekMnemonicForBackup
  };
}
