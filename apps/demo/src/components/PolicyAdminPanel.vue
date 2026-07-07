<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import type { WalletPolicyAction, WalletTransactionRiskLevel } from '@hd-wallet/shared';
import {
  DEMO_POLICY_ACTIONS,
  DEMO_POLICY_RISK_LEVELS,
  demoPolicyRegistry,
  type DemoPolicyRuleConfig,
  type DemoPolicyState
} from '../policy';
import { currentWalletConnectionMode } from '../wallet';

const state = ref<DemoPolicyState>(demoPolicyRegistry.snapshot());
const showForm = ref(false);
const editingRuleId = ref<string | null>(null);
const status = ref('');
const error = ref('');
const form = reactive({
  id: '',
  description: '',
  effect: 'warn' as 'allow' | 'warn' | 'deny',
  origins: '',
  chains: '',
  contracts: '',
  actions: [] as WalletPolicyAction[],
  riskLevels: [] as WalletTransactionRiskLevel[],
  nativeWei: '',
  erc20Token: '',
  erc20Symbol: '',
  erc20Amount: ''
});
let unsubscribe: (() => void) | null = null;

const enabled = computed({
  get: () => state.value.enabled,
  set: (value: boolean) => {
    demoPolicyRegistry.setEnabled(value);
    status.value = value ? 'Policy engine enabled for embedded SDK mode.' : 'Policy engine disabled. Existing wallet flows use the original behavior.';
  }
});
const embeddedMode = computed(() => currentWalletConnectionMode() === 'embedded');

function syncState() {
  state.value = demoPolicyRegistry.snapshot();
}

function splitText(input: string): string[] | undefined {
  const values = input
    .split(/[\n,]/)
    .map((value) => value.trim())
    .filter(Boolean);
  return values.length ? values : undefined;
}

function parseChains(input: string): number[] | undefined {
  const values = splitText(input);
  if (!values) return undefined;
  return values.map((value) => {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) throw new Error('Policy chain IDs must be positive integers.');
    return parsed;
  });
}

function startAddRule() {
  editingRuleId.value = null;
  Object.assign(form, {
    id: `rule-${Date.now().toString(36)}`,
    description: '',
    effect: 'warn',
    origins: '',
    chains: '',
    contracts: '',
    actions: ['sendTransaction', 'transferNative', 'transferToken'],
    riskLevels: ['high', 'unknown'],
    nativeWei: '',
    erc20Token: '',
    erc20Symbol: '',
    erc20Amount: ''
  });
  showForm.value = true;
  error.value = '';
  status.value = '';
}

function startEditRule(rule: DemoPolicyRuleConfig) {
  editingRuleId.value = rule.id;
  Object.assign(form, {
    id: rule.id,
    description: rule.description ?? '',
    effect: rule.effect,
    origins: (rule.origins ?? []).join('\n'),
    chains: (rule.chains ?? []).join(', '),
    contracts: (rule.contracts ?? []).join('\n'),
    actions: [...(rule.actions ?? [])],
    riskLevels: [...(rule.riskLevels ?? [])],
    nativeWei: rule.nativeWei ?? '',
    erc20Token: rule.erc20SpendLimits?.[0]?.token ?? '',
    erc20Symbol: rule.erc20SpendLimits?.[0]?.symbol ?? '',
    erc20Amount: rule.erc20SpendLimits?.[0]?.amount ?? ''
  });
  showForm.value = true;
  error.value = '';
  status.value = '';
}

function buildRuleInput(): DemoPolicyRuleConfig {
  const erc20SpendLimits = form.erc20Amount.trim()
    ? [{
        ...(form.erc20Token.trim() ? { token: form.erc20Token.trim() as `0x${string}` } : {}),
        ...(form.erc20Symbol.trim() ? { symbol: form.erc20Symbol.trim() } : {}),
        amount: form.erc20Amount.trim()
      }]
    : undefined;

  return {
    id: form.id,
    description: form.description,
    effect: form.effect,
    origins: splitText(form.origins),
    chains: parseChains(form.chains),
    actions: form.actions.length ? [...form.actions] : undefined,
    contracts: splitText(form.contracts) as `0x${string}`[] | undefined,
    riskLevels: form.riskLevels.length ? [...form.riskLevels] : undefined,
    nativeWei: form.nativeWei,
    erc20SpendLimits
  };
}

function saveRule() {
  error.value = '';
  status.value = '';
  try {
    const rule = demoPolicyRegistry.saveRule(buildRuleInput());
    showForm.value = false;
    editingRuleId.value = null;
    status.value = `Saved policy rule ${rule.id}.`;
  } catch (e) {
    error.value = (e as { message?: string }).message ?? 'Unable to save policy rule.';
  }
}

function removeRule(rule: DemoPolicyRuleConfig) {
  error.value = '';
  status.value = '';
  try {
    demoPolicyRegistry.removeRule(rule.id);
    if (editingRuleId.value === rule.id) {
      showForm.value = false;
      editingRuleId.value = null;
    }
    status.value = `Removed policy rule ${rule.id}.`;
  } catch (e) {
    error.value = (e as { message?: string }).message ?? 'Unable to remove policy rule.';
  }
}

function resetPolicy() {
  error.value = '';
  demoPolicyRegistry.reset();
  showForm.value = false;
  editingRuleId.value = null;
  status.value = 'Policy admin reset to default off.';
}

function toggleAction(action: WalletPolicyAction, checked: boolean) {
  const next = new Set(form.actions);
  if (checked) next.add(action);
  else next.delete(action);
  form.actions = Array.from(next);
}

function toggleRiskLevel(level: WalletTransactionRiskLevel, checked: boolean) {
  const next = new Set(form.riskLevels);
  if (checked) next.add(level);
  else next.delete(level);
  form.riskLevels = Array.from(next);
}

function inputChecked(event: Event): boolean {
  return (event.target as HTMLInputElement | null)?.checked ?? false;
}

onMounted(() => {
  syncState();
  unsubscribe = demoPolicyRegistry.subscribe(syncState);
});

onUnmounted(() => {
  unsubscribe?.();
  unsubscribe = null;
});
</script>

<template>
  <section class="policy-section" aria-label="Policy engine admin">
    <div class="policy-section-title">
      <div>
        <h3>Policy engine</h3>
        <span>persisted host admin · default off</span>
      </div>
      <label class="policy-switch">
        <input v-model="enabled" type="checkbox" />
        {{ enabled ? 'Enabled' : 'Disabled' }}
      </label>
    </div>

    <p class="policy-copy">
      Rules are stored in host localStorage and evaluated only by the embedded SDK service. Local-service mode keeps its daemon policy separate.
    </p>
    <p v-if="!embeddedMode" class="policy-note">
      Current mode is local-service, so this demo admin edits host policy state but does not change daemon-side decisions.
    </p>

    <div v-if="state.rules.length" class="policy-list">
      <article v-for="rule in state.rules" :key="rule.id" class="policy-row">
        <div>
          <strong>{{ rule.id }}</strong>
          <small>{{ rule.description || 'No description' }}</small>
          <small>
            {{ rule.actions?.join(', ') || 'all actions' }}
            <template v-if="rule.chains?.length"> · chains {{ rule.chains.join(', ') }}</template>
            <template v-if="rule.riskLevels?.length"> · risk {{ rule.riskLevels.join(', ') }}</template>
          </small>
        </div>
        <span class="policy-badge" :class="`is-${rule.effect}`">{{ rule.effect }}</span>
        <div class="policy-actions">
          <button class="policy-button" type="button" @click="startEditRule(rule)">Edit</button>
          <button class="policy-button" type="button" @click="removeRule(rule)">Delete</button>
        </div>
      </article>
    </div>
    <p v-else class="policy-note">No policy rules yet. Add a rule, then enable the engine when you want approvals to show warnings or blocks.</p>

    <div class="policy-actions">
      <button class="policy-button" type="button" @click="startAddRule">Add rule</button>
      <button class="policy-button" type="button" @click="resetPolicy">Reset policy</button>
    </div>

    <form v-if="showForm" class="policy-form" @submit.prevent="saveRule">
      <div class="policy-form-head">
        <strong>{{ editingRuleId ? 'Edit policy rule' : 'Add policy rule' }}</strong>
        <button class="policy-link-button" type="button" @click="showForm = false">Cancel</button>
      </div>
      <div class="policy-form-grid">
        <label class="policy-field">
          Rule ID
          <input v-model="form.id" :disabled="!!editingRuleId" />
        </label>
        <label class="policy-field">
          Effect
          <select v-model="form.effect">
            <option value="allow">allow</option>
            <option value="warn">warn</option>
            <option value="deny">deny</option>
          </select>
        </label>
        <label class="policy-field policy-field-wide">
          Description
          <input v-model="form.description" placeholder="Warn on high-risk transaction requests" />
        </label>
        <label class="policy-field policy-field-wide">
          Origins (comma or newline)
          <textarea v-model="form.origins" rows="2" placeholder="https://app.example" />
        </label>
        <label class="policy-field">
          Chains
          <input v-model="form.chains" placeholder="1, 97" />
        </label>
        <label class="policy-field">
          Native limit (wei)
          <input v-model="form.nativeWei" inputmode="numeric" placeholder="1000000000000000000" />
        </label>
        <label class="policy-field policy-field-wide">
          Contracts (comma or newline)
          <textarea v-model="form.contracts" rows="2" placeholder="0x..." />
        </label>
      </div>

      <div class="policy-check-grid">
        <fieldset>
          <legend>Actions</legend>
          <label v-for="action in DEMO_POLICY_ACTIONS" :key="action">
            <input :checked="form.actions.includes(action)" type="checkbox" @change="toggleAction(action, inputChecked($event))" />
            {{ action }}
          </label>
        </fieldset>
        <fieldset>
          <legend>Risk levels</legend>
          <label v-for="level in DEMO_POLICY_RISK_LEVELS" :key="level">
            <input :checked="form.riskLevels.includes(level)" type="checkbox" @change="toggleRiskLevel(level, inputChecked($event))" />
            {{ level }}
          </label>
        </fieldset>
      </div>

      <div class="policy-form-grid">
        <label class="policy-field">
          ERC20 limit token
          <input v-model="form.erc20Token" placeholder="0x... or leave empty" />
        </label>
        <label class="policy-field">
          ERC20 limit symbol
          <input v-model="form.erc20Symbol" placeholder="USDC" />
        </label>
        <label class="policy-field">
          ERC20 amount
          <input v-model="form.erc20Amount" inputmode="numeric" placeholder="1000000" />
        </label>
      </div>

      <button class="policy-button policy-button-primary" type="submit">Save rule</button>
    </form>

    <p v-if="status" class="policy-success" role="status">{{ status }}</p>
    <p v-if="error" class="policy-error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.policy-section {
  display: grid;
  gap: 12px;
  border-top: 1px solid var(--hdw-border);
  padding-top: 14px;
}

.policy-section-title,
.policy-actions,
.policy-form-head {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  justify-content: space-between;
}

.policy-section-title h3 {
  margin: 0;
  line-height: 1.25;
}

.policy-section-title span,
.policy-field,
.policy-copy,
.policy-note,
.policy-row small {
  color: var(--hdw-muted);
  font-size: 0.82rem;
  line-height: 1.5;
}

.policy-copy,
.policy-note {
  margin: 0;
}

.policy-switch {
  display: flex;
  gap: 7px;
  align-items: center;
  color: var(--hdw-ink);
  font-size: 0.82rem;
  font-weight: 800;
}

.policy-list,
.policy-form,
.policy-form-grid,
.policy-check-grid {
  display: grid;
  gap: 8px;
}

.policy-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  gap: 10px;
  align-items: center;
  border: 1px solid var(--hdw-border);
  border-radius: 12px;
  background: var(--hdw-surface);
  padding: 12px;
}

.policy-row strong,
.policy-row small {
  display: block;
}

.policy-badge {
  border: 1px solid var(--hdw-border);
  border-radius: 999px;
  background: var(--hdw-bg);
  color: var(--hdw-muted);
  font-size: 0.72rem;
  font-weight: 800;
  padding: 4px 8px;
  text-transform: uppercase;
}

.policy-badge.is-warn {
  border-color: var(--hdw-warning-border);
  background: var(--hdw-warning-bg);
  color: oklch(0.36 0.08 78);
}

.policy-badge.is-deny {
  border-color: oklch(0.82 0.08 30);
  background: oklch(0.97 0.025 30);
  color: oklch(0.36 0.12 30);
}

.policy-badge.is-allow {
  border-color: oklch(0.74 0.05 150);
  background: oklch(0.96 0.025 150);
  color: oklch(0.31 0.08 150);
}

.policy-button,
.policy-link-button {
  min-height: 36px;
  border: 1px solid var(--hdw-border);
  border-radius: 10px;
  background: var(--hdw-bg);
  color: var(--hdw-ink);
  cursor: pointer;
  font: inherit;
  font-size: 0.84rem;
  font-weight: 750;
  padding: 8px 12px;
}

.policy-link-button {
  min-height: auto;
  border: 0;
  color: var(--hdw-primary);
  padding: 0;
}

.policy-button-primary {
  border-color: var(--hdw-primary);
  background: var(--hdw-primary);
  color: var(--hdw-on-primary);
}

.policy-field {
  display: grid;
  gap: 7px;
  font-weight: 700;
}

.policy-form-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.policy-field-wide {
  grid-column: 1 / -1;
}

.policy-field input,
.policy-field textarea,
.policy-field select {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--hdw-border);
  border-radius: 10px;
  background: var(--hdw-bg);
  color: var(--hdw-ink);
  font: inherit;
  font-size: 0.88rem;
  padding: 9px 11px;
}

.policy-field textarea {
  resize: vertical;
}

.policy-check-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.policy-check-grid fieldset {
  display: grid;
  gap: 7px;
  margin: 0;
  border: 1px solid var(--hdw-border);
  border-radius: 12px;
  background: var(--hdw-surface);
  padding: 10px 12px 12px;
}

.policy-check-grid legend {
  color: var(--hdw-primary);
  font-size: 0.74rem;
  font-weight: 800;
  padding: 0 4px;
}

.policy-check-grid label {
  display: flex;
  gap: 7px;
  align-items: center;
  color: var(--hdw-muted);
  font-size: 0.82rem;
  font-weight: 700;
}

.policy-success,
.policy-error {
  margin: 0;
  border-radius: 10px;
  font-size: 0.86rem;
  font-weight: 650;
  padding: 10px 12px;
}

.policy-success {
  border: 1px solid oklch(0.82 0.05 150);
  background: oklch(0.96 0.025 150);
  color: oklch(0.31 0.08 150);
}

.policy-error {
  border: 1px solid oklch(0.82 0.08 30);
  background: oklch(0.97 0.025 30);
  color: oklch(0.36 0.12 30);
}

@media (max-width: 720px) {
  .policy-section-title,
  .policy-actions,
  .policy-form-head {
    flex-direction: column;
  }

  .policy-row,
  .policy-form-grid,
  .policy-check-grid {
    grid-template-columns: 1fr;
  }

  .policy-field-wide {
    grid-column: auto;
  }
}
</style>
