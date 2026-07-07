<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import type { WalletServiceEvent } from '@hd-wallet/shared';
import { useWalletService } from '../plugin';
import BackupGate from './BackupGate.vue';
import ChangePasswordModal from './ChangePasswordModal.vue';
import WalletAccountList from './WalletAccountList.vue';
import WalletLogin from './WalletLogin.vue';

const service = useWalletService();
const initialized = ref(false);
const phase = ref<'loading' | 'login' | 'backup' | 'wallet'>('loading');
const backupMnemonic = ref('');
const showChangePassword = ref(false);
let unsubscribe: (() => void) | null = null;

async function bootstrap() {
  initialized.value = await service.auth.isInitialized();
  if (initialized.value && await service.auth.isUnlocked()) {
    await afterUnlocked();
  } else {
    phase.value = 'login';
  }
}

async function afterUnlocked() {
  initialized.value = true;
  if (await service.auth.isBackedUp()) {
    backupMnemonic.value = '';
    phase.value = 'wallet';
    return;
  }
  backupMnemonic.value = '';
  phase.value = 'backup';
}

function afterSetup(mnemonic: string) {
  initialized.value = true;
  backupMnemonic.value = mnemonic;
  phase.value = 'backup';
}

async function lock() {
  await service.auth.lock();
  phase.value = 'login';
}

async function onReset() {
  initialized.value = false;
  backupMnemonic.value = '';
  phase.value = 'login';
}

function handleServiceEvent(event: WalletServiceEvent) {
  if (event.type === 'reset') {
    initialized.value = false;
    backupMnemonic.value = '';
    showChangePassword.value = false;
    phase.value = 'login';
    return;
  }
  if (event.type === 'locked') {
    backupMnemonic.value = '';
    showChangePassword.value = false;
    phase.value = 'login';
  }
}

onMounted(() => {
  unsubscribe = service.events.subscribe(handleServiceEvent);
  void bootstrap();
});

onUnmounted(() => {
  unsubscribe?.();
  unsubscribe = null;
});
</script>

<template>
  <div class="hdw-root">
    <div v-if="phase === 'loading'" class="hdw-panel hdw-auth">
      <p class="hdw-muted">Loading wallet service…</p>
    </div>

    <WalletLogin
      v-else-if="phase === 'login'"
      :initialized="initialized"
      @setup="afterSetup"
      @unlocked="afterUnlocked"
      @reset="onReset"
    />

    <BackupGate
      v-else-if="phase === 'backup'"
      :mnemonic="backupMnemonic"
      @done="phase = 'wallet'; backupMnemonic = ''"
    />

    <div v-else class="hdw-wallet-shell">
      <div class="hdw-shell-topbar">
        <span class="hdw-shell-title">HD Wallet Service Kit</span>
        <div class="hdw-actions">
          <button class="hdw-button" type="button" @click="showChangePassword = true">Change password</button>
          <button class="hdw-button" type="button" @click="lock">Lock</button>
        </div>
      </div>
      <WalletAccountList />
      <ChangePasswordModal
        v-if="showChangePassword"
        @close="showChangePassword = false"
      />
    </div>
  </div>
</template>
