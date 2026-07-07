<script setup lang="ts">
import { computed, ref } from 'vue';
import { RESET_DEVICE_CONFIRMATION } from '@hd-wallet/shared';
import { useWalletService } from '../plugin';

const props = defineProps<{ initialized: boolean }>();
const emit = defineEmits<{
  setup: [mnemonic: string];
  unlocked: [];
  reset: [];
}>();

const service = useWalletService();
const mode = ref<'choose' | 'create' | 'import'>('choose');
const password = ref('');
const confirmPassword = ref('');
const mnemonic = ref('');
const error = ref('');
const busy = ref(false);
const confirmingReset = ref(false);
const resetPassword = ref('');
const resetConfirmation = ref('');

const initFlow = computed(() => !props.initialized);
const wordCount = computed(() => mnemonic.value.trim() ? mnemonic.value.trim().split(/\s+/).length : 0);
const phraseOk = computed(() => mode.value !== 'import' || [12, 15, 18, 21, 24].includes(wordCount.value));
const passwordTooShort = computed(() => initFlow.value && password.value.length > 0 && password.value.length < 8);
const passwordMismatch = computed(() =>
  initFlow.value &&
  password.value.length > 0 &&
  confirmPassword.value.length > 0 &&
  password.value !== confirmPassword.value
);
const submitHint = computed(() => {
  if (!initFlow.value || busy.value) return '';
  if (passwordTooShort.value) return 'Use at least 8 characters.';
  if (passwordMismatch.value) return 'Passwords do not match.';
  if (mode.value === 'import' && mnemonic.value.trim() && !phraseOk.value) {
    return 'Recovery phrase must be 12, 15, 18, 21, or 24 words.';
  }
  return '';
});
const canSubmit = computed(() => {
  if (busy.value) return false;
  if (!initFlow.value) return password.value.length > 0;
  return password.value.length >= 8 && password.value === confirmPassword.value && phraseOk.value;
});
const canResetDevice = computed(() =>
  !busy.value &&
  resetPassword.value.length > 0 &&
  resetConfirmation.value === RESET_DEVICE_CONFIRMATION
);

function resetFields() {
  password.value = '';
  confirmPassword.value = '';
  mnemonic.value = '';
}

function resetDangerFields() {
  resetPassword.value = '';
  resetConfirmation.value = '';
}

function messageFor(errorValue: unknown): string {
  const anyError = errorValue as { code?: string; retryAfterMs?: number; message?: string };
  if (anyError.code === 'BAD_PASSWORD') return 'Password is incorrect.';
  if (anyError.code === 'INVALID_PASSWORD') return 'Use at least 8 characters.';
  if (anyError.code === 'INVALID_MNEMONIC') return 'Recovery phrase is invalid. Check spelling and order.';
  if (anyError.code === 'VAULT_EXISTS') return 'A wallet already exists on this device.';
  if (anyError.code === 'LOCKED_OUT') return `Too many attempts. Try again in ${Math.ceil((anyError.retryAfterMs ?? 0) / 1000)} seconds.`;
  return anyError.message ?? 'Something went wrong.';
}

async function submit() {
  if (!canSubmit.value) return;
  error.value = '';
  busy.value = true;
  try {
    if (initFlow.value && mode.value === 'create') {
      const result = await service.auth.setup({ password: password.value, wordCount: 12 });
      emit('setup', result.mnemonic);
    } else if (initFlow.value && mode.value === 'import') {
      await service.auth.setupFromMnemonic({ password: password.value, mnemonic: mnemonic.value });
      emit('unlocked');
    } else {
      await service.auth.unlock({ password: password.value });
      emit('unlocked');
    }
    resetFields();
  } catch (e) {
    error.value = messageFor(e);
    password.value = '';
    confirmPassword.value = '';
  } finally {
    busy.value = false;
  }
}

async function resetDevice() {
  if (!canResetDevice.value) return;
  error.value = '';
  busy.value = true;
  try {
    await service.auth.resetDevice({
      password: resetPassword.value,
      confirmation: resetConfirmation.value
    });
    confirmingReset.value = false;
    resetFields();
    resetDangerFields();
    emit('reset');
  } catch (e) {
    error.value = messageFor(e);
    resetPassword.value = '';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="hdw-panel hdw-auth" aria-labelledby="hdw-login-title">
    <div v-if="initFlow && mode === 'choose'" class="hdw-stack">
      <p class="hdw-kicker">Embedded wallet service</p>
      <h1 id="hdw-login-title">Set up your local wallet</h1>
      <p class="hdw-muted">Create a new recovery phrase or restore an existing EVM wallet. Secrets stay encrypted in the local vault.</p>
      <div class="hdw-actions-vertical">
        <button class="hdw-button hdw-button-primary" type="button" @click="mode = 'create'">Create new wallet</button>
        <button class="hdw-button" type="button" @click="mode = 'import'">Import recovery phrase</button>
      </div>
    </div>

    <form v-else class="hdw-stack" @submit.prevent="submit">
      <button v-if="initFlow" class="hdw-link-button" type="button" @click="mode = 'choose'; error = ''; resetFields()">← Back</button>
      <p class="hdw-kicker">{{ initFlow ? 'First run' : 'Welcome back' }}</p>
      <h1 id="hdw-login-title">{{ !initFlow ? 'Unlock wallet' : mode === 'import' ? 'Import recovery phrase' : 'Create wallet' }}</h1>
      <p class="hdw-muted">
        {{ !initFlow ? 'Enter your local password to decrypt the vault.' : mode === 'import' ? 'Paste your 12, 15, 18, 21, or 24 word phrase and set a local password.' : 'Set a local password. The generated recovery phrase appears once for backup.' }}
      </p>

      <label v-if="initFlow && mode === 'import'" class="hdw-field">
        <span>Recovery phrase</span>
        <textarea v-model="mnemonic" rows="4" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="word one word two ..." />
        <small>{{ wordCount }} words</small>
      </label>

      <label class="hdw-field">
        <span>Password</span>
        <input v-model="password" type="password" :autocomplete="initFlow ? 'new-password' : 'current-password'" placeholder="At least 8 characters" />
        <small v-if="passwordTooShort" class="hdw-field-error">Use at least 8 characters.</small>
      </label>

      <label v-if="initFlow" class="hdw-field">
        <span>Confirm password</span>
        <input v-model="confirmPassword" type="password" autocomplete="new-password" placeholder="Repeat password" />
        <small v-if="passwordMismatch" class="hdw-field-error">Passwords do not match.</small>
      </label>

      <p v-if="submitHint" class="hdw-form-hint" role="status">{{ submitHint }}</p>
      <p v-if="error" class="hdw-error" role="alert">{{ error }}</p>

      <button class="hdw-button hdw-button-primary" type="submit" :disabled="!canSubmit">
        {{ busy ? 'Working…' : !initFlow ? 'Unlock' : mode === 'import' ? 'Import and continue' : 'Create and continue' }}
      </button>

      <div v-if="!initFlow" class="hdw-reset-zone">
        <button v-if="!confirmingReset" class="hdw-link-button" type="button" @click="confirmingReset = true; error = ''; resetDangerFields()">Erase local vault</button>
        <div v-else class="hdw-warning-box">
          <p>Reset removes the local vault from this device. Enter your password and type <strong>{{ RESET_DEVICE_CONFIRMATION }}</strong> to continue.</p>
          <label class="hdw-field">
            <span>Password</span>
            <input
              v-model="resetPassword"
              type="password"
              autocomplete="current-password"
              placeholder="Local wallet password"
              @keydown.enter.prevent
            />
          </label>
          <label class="hdw-field">
            <span>Confirmation</span>
            <input
              v-model="resetConfirmation"
              type="text"
              autocomplete="off"
              autocapitalize="off"
              autocorrect="off"
              spellcheck="false"
              :placeholder="RESET_DEVICE_CONFIRMATION"
              @keydown.enter.prevent
            />
          </label>
          <div class="hdw-actions">
            <button class="hdw-button" type="button" @click="confirmingReset = false; resetDangerFields()">Cancel</button>
            <button class="hdw-button hdw-button-danger" type="button" :disabled="!canResetDevice" @click="resetDevice">Erase local vault</button>
          </div>
        </div>
      </div>
    </form>
  </section>
</template>
