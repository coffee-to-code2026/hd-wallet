<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { HdDiscoveryCandidate } from '@hd-wallet/shared';
import { useWalletService } from '../plugin';

const emit = defineEmits<{
  close: [];
  recovered: [];
}>();

const service = useWalletService();
const busy = ref(false);
const error = ref('');
const scanned = ref<HdDiscoveryCandidate[]>([]);
const selected = ref<number[]>([]);
const stoppedBy = ref<'gapLimit' | 'maxScan'>('maxScan');

const actionable = computed(() => scanned.value.filter((candidate) => candidate.used && !candidate.alreadyAdded));

async function scan() {
  busy.value = true;
  error.value = '';
  try {
    const result = await service.accounts.discoverHdAccounts();
    scanned.value = result.candidates;
    stoppedBy.value = result.stoppedBy;
    selected.value = actionable.value.map((candidate) => candidate.hdIndex);
  } catch (e) {
    error.value = (e as { message?: string }).message ?? 'Unable to discover HD accounts.';
  } finally {
    busy.value = false;
  }
}

function isSelected(hdIndex: number) {
  return selected.value.includes(hdIndex);
}

function toggle(hdIndex: number) {
  selected.value = isSelected(hdIndex)
    ? selected.value.filter((value) => value !== hdIndex)
    : [...selected.value, hdIndex].sort((a, b) => a - b);
}

async function recoverSelected() {
  if (!selected.value.length) return;
  busy.value = true;
  error.value = '';
  try {
    await service.accounts.recoverHdAccounts({ hdIndexes: selected.value });
    emit('recovered');
  } catch (e) {
    error.value = (e as { message?: string }).message ?? 'Unable to recover HD accounts.';
  } finally {
    busy.value = false;
  }
}

onMounted(scan);
</script>

<template>
  <div class="hdw-dialog-backdrop" role="presentation">
    <div class="hdw-dialog hdw-discovery-dialog" role="dialog" aria-modal="true" aria-label="Discover HD accounts">
      <div class="hdw-stack">
        <div>
          <p class="hdw-kicker">Account discovery</p>
          <h2>Discover HD accounts</h2>
          <p class="hdw-muted">
            Scan forward from the next HD index and look for addresses with balance or transaction history.
          </p>
        </div>

        <p v-if="error" class="hdw-error" role="alert">{{ error }}</p>

        <div class="hdw-warning-box">
          <p class="hdw-warning-text">
            Stops when {{ stoppedBy === 'gapLimit' ? 'the gap limit is reached' : 'the scan window is exhausted' }}.
          </p>
        </div>

        <div v-if="busy" class="hdw-muted">Scanning HD path…</div>

        <div v-else class="hdw-stack">
          <div v-if="!scanned.length" class="hdw-muted">No accounts were scanned.</div>

          <div v-else class="hdw-discovery-list">
            <label
              v-for="candidate in scanned"
              :key="candidate.hdIndex"
              class="hdw-discovery-row"
              :class="{ 'is-disabled': candidate.alreadyAdded || !candidate.used }"
            >
              <input
                :checked="isSelected(candidate.hdIndex)"
                :disabled="candidate.alreadyAdded || !candidate.used"
                type="checkbox"
                @change="toggle(candidate.hdIndex)"
              />
              <div class="hdw-discovery-main">
                <div class="hdw-account-name">Account {{ candidate.hdIndex + 1 }}</div>
                <div class="hdw-account-meta">
                  <span class="hdw-mono">{{ candidate.address }}</span>
                  <span class="hdw-badge">{{ candidate.path }}</span>
                  <span v-if="candidate.used" class="hdw-badge">Used</span>
                  <span v-else class="hdw-badge">Empty</span>
                  <span v-if="candidate.alreadyAdded" class="hdw-badge">Already added</span>
                </div>
                <div class="hdw-account-meta">
                  <span>Balance: {{ candidate.balance.toString() }}</span>
                  <span>Nonce: {{ candidate.transactionCount }}</span>
                </div>
              </div>
            </label>
          </div>
        </div>

        <div class="hdw-actions">
          <button class="hdw-button" type="button" :disabled="busy" @click="emit('close')">Close</button>
          <button class="hdw-button" type="button" :disabled="busy" @click="scan">Rescan</button>
          <button class="hdw-button hdw-button-primary" type="button" :disabled="busy || !selected.length" @click="recoverSelected">
            Recover selected
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
