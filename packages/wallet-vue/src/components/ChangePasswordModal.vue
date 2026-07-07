<script setup lang="ts">
import { computed, ref } from 'vue';
import { useWalletService } from '../plugin';

const emit = defineEmits<{
  close: [];
  changed: [];
}>();

const service = useWalletService();
const currentPassword = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const error = ref('');
const busy = ref(false);
const changed = ref(false);

const newPasswordTooShort = computed(() => newPassword.value.length > 0 && newPassword.value.length < 8);
const passwordMismatch = computed(() =>
  newPassword.value.length > 0 &&
  confirmPassword.value.length > 0 &&
  newPassword.value !== confirmPassword.value
);
const canSubmit = computed(() =>
  !busy.value &&
  currentPassword.value.length > 0 &&
  newPassword.value.length >= 8 &&
  newPassword.value === confirmPassword.value
);

function clearFields() {
  currentPassword.value = '';
  newPassword.value = '';
  confirmPassword.value = '';
}

function messageFor(errorValue: unknown): string {
  const anyError = errorValue as { code?: string; retryAfterMs?: number; message?: string };
  if (anyError.code === 'BAD_PASSWORD') return 'Current password is incorrect.';
  if (anyError.code === 'INVALID_PASSWORD') return 'Use at least 8 characters for the new password.';
  if (anyError.code === 'LOCKED_OUT') return `Too many attempts. Try again in ${Math.ceil((anyError.retryAfterMs ?? 0) / 1000)} seconds.`;
  return anyError.message ?? 'Unable to change password.';
}

async function submit() {
  if (!canSubmit.value) return;
  error.value = '';
  busy.value = true;
  try {
    await service.auth.changePassword({
      currentPassword: currentPassword.value,
      newPassword: newPassword.value
    });
    clearFields();
    changed.value = true;
    emit('changed');
  } catch (e) {
    error.value = messageFor(e);
    currentPassword.value = '';
  } finally {
    busy.value = false;
  }
}

function close() {
  clearFields();
  error.value = '';
  emit('close');
}
</script>

<template>
  <div class="hdw-dialog-backdrop" role="presentation" @click.self="close">
    <section class="hdw-dialog" role="dialog" aria-modal="true" aria-labelledby="hdw-change-password-title">
      <div v-if="changed" class="hdw-stack">
        <p class="hdw-kicker">Security</p>
        <h2 id="hdw-change-password-title">Password changed</h2>
        <p class="hdw-success-box">Your vault was re-encrypted with the new password. Use it the next time you unlock this wallet.</p>
        <div class="hdw-actions hdw-actions-end">
          <button class="hdw-button hdw-button-primary" type="button" @click="close">Done</button>
        </div>
      </div>

      <form v-else class="hdw-stack" @submit.prevent="submit">
        <p class="hdw-kicker">Security</p>
        <h2 id="hdw-change-password-title">Change wallet password</h2>
        <p class="hdw-muted">Re-encrypt the local vault with a new password. This does not change the recovery phrase or account addresses.</p>

        <label class="hdw-field">
          <span>Current password</span>
          <input v-model="currentPassword" type="password" autocomplete="current-password" placeholder="Current local password" />
        </label>

        <label class="hdw-field">
          <span>New password</span>
          <input v-model="newPassword" type="password" autocomplete="new-password" placeholder="At least 8 characters" />
          <small v-if="newPasswordTooShort" class="hdw-field-error">Use at least 8 characters.</small>
        </label>

        <label class="hdw-field">
          <span>Confirm new password</span>
          <input v-model="confirmPassword" type="password" autocomplete="new-password" placeholder="Repeat new password" />
          <small v-if="passwordMismatch" class="hdw-field-error">Passwords do not match.</small>
        </label>

        <p v-if="error" class="hdw-error" role="alert">{{ error }}</p>

        <div class="hdw-actions hdw-actions-end">
          <button class="hdw-button" type="button" @click="close">Cancel</button>
          <button class="hdw-button hdw-button-primary" type="submit" :disabled="!canSubmit">
            {{ busy ? 'Changing…' : 'Change password' }}
          </button>
        </div>
      </form>
    </section>
  </div>
</template>
