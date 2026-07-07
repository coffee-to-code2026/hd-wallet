<script setup lang="ts">
import { ref } from 'vue';
import { useWalletService } from '../plugin';

const emit = defineEmits<{ close: []; imported: [] }>();
const service = useWalletService();
const privateKey = ref('');
const name = ref('');
const error = ref('');
const busy = ref(false);

async function submit() {
  error.value = '';
  busy.value = true;
  try {
    await service.accounts.importPrivateKey({ privateKey: privateKey.value, name: name.value || undefined });
    privateKey.value = '';
    name.value = '';
    emit('imported');
  } catch (e) {
    const code = (e as { code?: string }).code;
    error.value = code === 'INVALID_PRIVATE_KEY' ? 'Private key must be a 32-byte hex value.' : code === 'ACCOUNT_EXISTS' ? 'That address already exists in this vault.' : ((e as { message?: string }).message ?? 'Import failed.');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="hdw-dialog-backdrop" role="presentation" @click.self="emit('close')">
    <section class="hdw-dialog" role="dialog" aria-modal="true" aria-labelledby="hdw-import-title">
      <div class="hdw-stack">
        <p class="hdw-kicker">Imported account</p>
        <h2 id="hdw-import-title">Import private key</h2>
        <p class="hdw-muted">The private key is encrypted into the local vault. Keep an external backup before deleting this account later.</p>
        <label class="hdw-field">
          <span>Private key</span>
          <input v-model="privateKey" class="hdw-mono" type="password" autocomplete="off" placeholder="0x…" />
        </label>
        <label class="hdw-field">
          <span>Name optional</span>
          <input v-model="name" type="text" maxlength="40" placeholder="Imported account" />
        </label>
        <p v-if="error" class="hdw-error" role="alert">{{ error }}</p>
        <div class="hdw-actions">
          <button class="hdw-button" type="button" @click="emit('close')">Cancel</button>
          <button class="hdw-button hdw-button-primary" type="button" :disabled="!privateKey || busy" @click="submit">{{ busy ? 'Importing…' : 'Import' }}</button>
        </div>
      </div>
    </section>
  </div>
</template>
