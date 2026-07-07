<script setup lang="ts">
import { computed, ref } from 'vue';
import { useWalletService } from '../plugin';

const props = defineProps<{ mnemonic: string }>();
const emit = defineEmits<{ done: [] }>();
const service = useWalletService();
const step = ref<'reveal' | 'show' | 'quiz'>(props.mnemonic ? 'show' : 'reveal');
const revealedMnemonic = ref(props.mnemonic);
const revealPassword = ref('');
const answers = ref<Record<number, string>>({});
const error = ref('');
const busy = ref(false);
const words = computed(() => revealedMnemonic.value.split(' ').filter(Boolean));
const canReveal = computed(() => !busy.value && revealPassword.value.length > 0);

function pickQuiz(count: number): number[] {
  const indices = Array.from({ length: count }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices.slice(0, Math.min(3, count)).sort((a, b) => a - b);
}

const quiz = ref<number[]>([]);

function messageFor(errorValue: unknown): string {
  const anyError = errorValue as { code?: string; retryAfterMs?: number; message?: string };
  if (anyError.code === 'BAD_PASSWORD') return 'Password is incorrect.';
  if (anyError.code === 'INVALID_PASSWORD') return 'Use at least 8 characters.';
  if (anyError.code === 'LOCKED_OUT') return `Too many attempts. Try again in ${Math.ceil((anyError.retryAfterMs ?? 0) / 1000)} seconds.`;
  return anyError.message ?? 'Unable to reveal recovery phrase.';
}

async function revealMnemonic() {
  if (!canReveal.value) return;
  error.value = '';
  busy.value = true;
  try {
    revealedMnemonic.value = await service.auth.peekMnemonicForBackup({ password: revealPassword.value });
    revealPassword.value = '';
    step.value = 'show';
  } catch (e) {
    error.value = messageFor(e);
    revealPassword.value = '';
  } finally {
    busy.value = false;
  }
}

function startQuiz() {
  quiz.value = pickQuiz(words.value.length);
  answers.value = {};
  error.value = '';
  step.value = 'quiz';
}

async function verify() {
  const ok = quiz.value.every((index) => answers.value[index]?.trim().toLowerCase() === words.value[index]?.toLowerCase());
  if (!ok) {
    error.value = 'One or more words do not match. Check your written backup.';
    return;
  }
  busy.value = true;
  try {
    await service.auth.confirmBackup({ checkedAt: Date.now() });
    emit('done');
  } catch (e) {
    error.value = (e as { message?: string }).message ?? 'Unable to confirm backup.';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="hdw-panel hdw-auth" aria-labelledby="hdw-backup-title">
    <div v-if="step === 'reveal'" class="hdw-stack">
      <p class="hdw-kicker">Recovery phrase</p>
      <h1 id="hdw-backup-title">Confirm your password</h1>
      <p class="hdw-muted">Enter your local password to reveal the recovery phrase for backup.</p>
      <label class="hdw-field">
        <span>Password</span>
        <input
          v-model="revealPassword"
          type="password"
          autocomplete="current-password"
          placeholder="Local wallet password"
        />
      </label>
      <p v-if="error" class="hdw-error" role="alert">{{ error }}</p>
      <button class="hdw-button hdw-button-primary" type="button" :disabled="!canReveal" @click="revealMnemonic">
        {{ busy ? 'Checking…' : 'Reveal recovery phrase' }}
      </button>
    </div>

    <div v-else-if="step === 'show'" class="hdw-stack">
      <p class="hdw-kicker">Recovery phrase</p>
      <h1 id="hdw-backup-title">Write these words down</h1>
      <p class="hdw-muted">This phrase is the only way to restore HD accounts. Do not share it, screenshot it, or paste it into another app.</p>
      <div class="hdw-mnemonic-grid" aria-label="Recovery phrase words">
        <div v-for="(word, index) in words" :key="index" class="hdw-mnemonic-word">
          <span>{{ index + 1 }}</span>
          <strong>{{ word }}</strong>
        </div>
      </div>
      <p class="hdw-warning-text">Anyone with this phrase can control the wallet.</p>
      <button class="hdw-button hdw-button-primary" type="button" @click="startQuiz">I wrote it down</button>
    </div>

    <div v-else class="hdw-stack">
      <button class="hdw-link-button" type="button" @click="step = 'show'; error = ''">← Review words</button>
      <p class="hdw-kicker">Backup check</p>
      <h1>Confirm your backup</h1>
      <p class="hdw-muted">Enter the requested words from your written recovery phrase.</p>
      <label v-for="index in quiz" :key="index" class="hdw-field">
        <span>Word {{ index + 1 }}</span>
        <input v-model="answers[index]" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" />
      </label>
      <p v-if="error" class="hdw-error" role="alert">{{ error }}</p>
      <button class="hdw-button hdw-button-primary" type="button" :disabled="busy" @click="verify">{{ busy ? 'Checking…' : 'Confirm and continue' }}</button>
    </div>
  </section>
</template>
