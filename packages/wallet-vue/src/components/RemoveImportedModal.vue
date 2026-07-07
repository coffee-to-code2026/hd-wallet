<script setup lang="ts">
import { ref } from 'vue';
import type { PublicAccount } from '@hd-wallet/shared';
import { useWalletService } from '../plugin';

const props = defineProps<{ account: PublicAccount }>();
const emit = defineEmits<{ close: []; removed: [] }>();
const service = useWalletService();
const password = ref('');
const error = ref('');
const busy = ref(false);

async function remove() {
  error.value = '';
  busy.value = true;
  try {
    await service.accounts.removeImportedAccount({ accountId: props.account.id, password: password.value });
    password.value = '';
    emit('removed');
  } catch (e) {
    error.value = (e as { code?: string }).code === 'BAD_PASSWORD' ? 'Password is incorrect.' : ((e as { message?: string }).message ?? 'Unable to remove account.');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="hdw-dialog-backdrop" role="presentation" @click.self="emit('close')">
    <section class="hdw-dialog" role="dialog" aria-modal="true" aria-labelledby="hdw-remove-title">
      <div class="hdw-stack">
        <p class="hdw-kicker">Imported account</p>
        <h2 id="hdw-remove-title">Remove imported account</h2>
        <div class="hdw-warning-box">
          <p>You are removing {{ account.name }}. If the private key is not backed up elsewhere, this account cannot be restored from the recovery phrase.</p>
        </div>
        <label class="hdw-field">
          <span>Wallet password</span>
          <input v-model="password" type="password" autocomplete="current-password" />
        </label>
        <p v-if="error" class="hdw-error" role="alert">{{ error }}</p>
        <div class="hdw-actions">
          <button class="hdw-button" type="button" @click="emit('close')">Cancel</button>
          <button class="hdw-button hdw-button-danger" type="button" :disabled="!password || busy" @click="remove">{{ busy ? 'Removing…' : 'Remove' }}</button>
        </div>
      </div>
    </section>
  </div>
</template>
