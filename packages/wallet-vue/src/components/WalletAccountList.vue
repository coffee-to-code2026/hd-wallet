<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import type { WalletServiceEvent } from '@hd-wallet/shared';
import type { PublicAccount } from '@hd-wallet/shared';
import { useWalletService } from '../plugin';
import ImportPrivateKeyModal from './ImportPrivateKeyModal.vue';
import ExportPrivateKeyModal from './ExportPrivateKeyModal.vue';
import DiscoverHdAccountsModal from './DiscoverHdAccountsModal.vue';
import RemoveImportedModal from './RemoveImportedModal.vue';

const service = useWalletService();
const accounts = ref<PublicAccount[]>([]);
const selected = ref<PublicAccount | null>(null);
const includeHidden = ref(false);
const busy = ref(false);
const error = ref('');
const showImport = ref(false);
const showDiscover = ref(false);
const exportAccount = ref<PublicAccount | null>(null);
const removeAccount = ref<PublicAccount | null>(null);
let unsubscribe: (() => void) | null = null;
let refreshQueued = false;

function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

async function refresh() {
  accounts.value = await service.accounts.listAccounts({ includeHidden: includeHidden.value });
  selected.value = await service.accounts.selectedAccount();
}

async function select(account: PublicAccount) {
  selected.value = await service.accounts.selectAccount({ accountId: account.id });
  await refresh();
}

async function createAccount() {
  busy.value = true;
  error.value = '';
  try {
    await service.accounts.createHdAccount();
    await refresh();
  } catch (e) {
    error.value = (e as { message?: string }).message ?? 'Unable to create account.';
  } finally {
    busy.value = false;
  }
}

async function rename(account: PublicAccount) {
  const name = window.prompt('Account name', account.name);
  if (!name) return;
  await service.accounts.renameAccount({ accountId: account.id, name });
  await refresh();
}

async function toggleHidden(account: PublicAccount) {
  await service.accounts.hideAccount({ accountId: account.id, hidden: !account.hidden });
  await refresh();
}

async function copyAddress(account: PublicAccount) {
  await navigator.clipboard?.writeText(account.address);
}

function scheduleRefresh(event?: WalletServiceEvent) {
  if (event && !['accountsChanged', 'selectedAccountChanged', 'unlocked'].includes(event.type)) return;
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
</script>

<template>
  <section class="hdw-wallet" aria-labelledby="hdw-wallet-title">
    <header class="hdw-wallet-header">
      <div>
        <p class="hdw-kicker">Local vault</p>
        <h1 id="hdw-wallet-title">Wallet accounts</h1>
        <p class="hdw-muted">Manage HD and imported EVM accounts through the service boundary.</p>
      </div>
      <div class="hdw-header-actions">
        <button class="hdw-button" type="button" :disabled="busy" @click="createAccount">{{ busy ? 'Creating…' : 'Create HD account' }}</button>
        <button class="hdw-button" type="button" @click="showDiscover = true">Discover HD accounts</button>
        <button class="hdw-button hdw-button-primary" type="button" @click="showImport = true">Import private key</button>
      </div>
    </header>

    <p v-if="error" class="hdw-error" role="alert">{{ error }}</p>

    <label class="hdw-checkbox">
      <input v-model="includeHidden" type="checkbox" @change="refresh" />
      <span>Show hidden accounts</span>
    </label>

    <div class="hdw-account-list">
      <article
        v-for="account in accounts"
        :key="account.id"
        class="hdw-account-row"
        :class="{ 'is-selected': selected?.id === account.id, 'is-hidden': account.hidden }"
      >
        <button class="hdw-account-main" type="button" @click="select(account)">
          <span class="hdw-account-name">{{ account.name }}</span>
          <span class="hdw-account-meta">
            <span class="hdw-mono">{{ shortAddress(account.address) }}</span>
            <span v-if="account.type === 'imported'" class="hdw-badge">Imported</span>
            <span v-if="account.hidden" class="hdw-badge">Hidden</span>
          </span>
        </button>
        <div class="hdw-row-actions">
          <button class="hdw-link-button" type="button" @click="copyAddress(account)">Copy</button>
          <button class="hdw-link-button" type="button" @click="rename(account)">Rename</button>
          <button class="hdw-link-button" type="button" @click="toggleHidden(account)">{{ account.hidden ? 'Unhide' : 'Hide' }}</button>
          <button class="hdw-link-button" type="button" @click="exportAccount = account">Export</button>
          <button v-if="account.type === 'imported'" class="hdw-link-button hdw-link-danger" type="button" @click="removeAccount = account">Remove</button>
        </div>
      </article>
    </div>

    <DiscoverHdAccountsModal
      v-if="showDiscover"
      @close="showDiscover = false"
      @recovered="showDiscover = false; refresh()"
    />
    <ImportPrivateKeyModal v-if="showImport" @close="showImport = false" @imported="showImport = false; refresh()" />
    <ExportPrivateKeyModal v-if="exportAccount" :account="exportAccount" @close="exportAccount = null" />
    <RemoveImportedModal v-if="removeAccount" :account="removeAccount" @close="removeAccount = null" @removed="removeAccount = null; refresh()" />
  </section>
</template>
