<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import type { PublicAccount } from '@hd-wallet/shared';
import { useWalletService } from '../plugin';

const props = defineProps<{ account: PublicAccount }>();
const emit = defineEmits<{ close: [] }>();
const service = useWalletService();
const step = ref<'warning' | 'password' | 'reveal'>('warning');
const password = ref('');
const privateKey = ref('');
const error = ref('');
const busy = ref(false);
const copied = ref(false);
const revealSeconds = ref(60);
let revealTimer: ReturnType<typeof setInterval> | null = null;

function clearRevealTimer() {
  if (revealTimer) {
    clearInterval(revealTimer);
    revealTimer = null;
  }
}

function clearSecretState() {
  clearRevealTimer();
  privateKey.value = '';
  password.value = '';
  copied.value = false;
  revealSeconds.value = 60;
}

function hideRevealedKey() {
  clearSecretState();
  step.value = 'password';
}

function startRevealTimer() {
  clearRevealTimer();
  revealSeconds.value = 60;
  revealTimer = setInterval(() => {
    revealSeconds.value -= 1;
    if (revealSeconds.value <= 0) {
      hideRevealedKey();
    }
  }, 1000);
}

function close() {
  clearSecretState();
  emit('close');
}

async function reveal() {
  error.value = '';
  busy.value = true;
  try {
    const result = await service.accounts.exportPrivateKey({ accountId: props.account.id, password: password.value });
    privateKey.value = result.privateKey;
    password.value = '';
    copied.value = false;
    step.value = 'reveal';
    startRevealTimer();
  } catch (e) {
    error.value = (e as { code?: string }).code === 'BAD_PASSWORD' ? 'Password is incorrect.' : ((e as { message?: string }).message ?? 'Unable to export private key.');
  } finally {
    busy.value = false;
  }
}

async function copyKey() {
  await navigator.clipboard?.writeText(privateKey.value);
  copied.value = true;
}

onBeforeUnmount(clearSecretState);
</script>

<template>
  <div class="hdw-dialog-backdrop" role="presentation" @click.self="close">
    <section class="hdw-dialog" role="dialog" aria-modal="true" aria-labelledby="hdw-export-title">
      <div class="hdw-stack">
        <p class="hdw-kicker">Sensitive export</p>
        <h2 id="hdw-export-title">Export private key</h2>
        <p class="hdw-muted">{{ account.name }} · <span class="hdw-mono">{{ account.address }}</span></p>

        <template v-if="step === 'warning'">
          <div class="hdw-warning-box">
            <p>This reveals a key that can control this account. Only continue in a private environment and never paste it into untrusted software.</p>
          </div>
          <div class="hdw-actions">
            <button class="hdw-button" type="button" @click="close">Cancel</button>
            <button class="hdw-button hdw-button-danger" type="button" @click="step = 'password'">Continue</button>
          </div>
        </template>

        <template v-else-if="step === 'password'">
          <label class="hdw-field">
            <span>Wallet password</span>
            <input v-model="password" type="password" autocomplete="current-password" />
          </label>
          <p v-if="error" class="hdw-error" role="alert">{{ error }}</p>
          <div class="hdw-actions">
            <button class="hdw-button" type="button" @click="clearSecretState(); step = 'warning'; error = ''">Back</button>
            <button class="hdw-button hdw-button-danger" type="button" :disabled="!password || busy" @click="reveal">{{ busy ? 'Checking…' : 'Reveal key' }}</button>
          </div>
        </template>

        <template v-else>
          <label class="hdw-field">
            <span>Private key</span>
            <textarea class="hdw-mono" :value="privateKey" rows="3" readonly />
          </label>
          <p class="hdw-muted">This key auto-hides in {{ revealSeconds }}s. Close this dialog to clear it immediately.</p>
          <p v-if="copied" class="hdw-warning-text" role="status">Copied. Clear your clipboard after storing the key safely.</p>
          <div class="hdw-actions">
            <button class="hdw-button" type="button" @click="copyKey">Copy</button>
            <button class="hdw-button" type="button" @click="hideRevealedKey">Hide key</button>
            <button class="hdw-button hdw-button-primary" type="button" @click="close">Done</button>
          </div>
        </template>
      </div>
    </section>
  </div>
</template>
