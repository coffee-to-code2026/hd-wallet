<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { ApprovalRequest, WalletApprovalController } from '@hd-wallet/shared';
import {
  balanceChangeDirectionLabel,
  buildTransactionReviewRows,
  formatBalanceChange,
  formatPermissionApproval,
  riskLevelLabel,
  shortAddress,
  uniqueWarnings
} from '../approvalDisplay';

const props = defineProps<{
  controller: WalletApprovalController;
}>();

const request = ref<ApprovalRequest | null>(props.controller.getCurrentRequest());
let unsubscribe: (() => void) | null = null;

const title = computed(() => {
  if (!request.value) return '';
  if (request.value.kind === 'signMessage') return 'Approve message signature';
  if (request.value.kind === 'signTypedData') return 'Approve typed-data signature';
  return 'Approve transaction signature';
});

function stringifyPayload(payload: unknown): string {
  return JSON.stringify(
    payload,
    (_key, value) => typeof value === 'bigint' ? value.toString() : value,
    2
  ) ?? '';
}

const detail = computed(() => {
  if (!request.value) return '';
  if (request.value.kind === 'signMessage') {
    const message = request.value.payload.message;
    return typeof message === 'string' ? message : stringifyPayload(message);
  }
  if (request.value.kind === 'signTypedData') {
    return stringifyPayload(
      {
        primaryType: request.value.payload.primaryType,
        domain: request.value.payload.domain,
        message: request.value.payload.message
      }
    );
  }
  return stringifyPayload(request.value.payload.transaction);
});

const risk = computed(() => request.value?.kind === 'signTransaction' ? request.value.payload.risk : undefined);
const simulation = computed(() => risk.value?.simulation);
const policy = computed(() => request.value?.policy ?? risk.value?.policy);
const reviewRows = computed(() => buildTransactionReviewRows(request.value));
const warnings = computed(() => uniqueWarnings([
  ...(risk.value?.warnings ?? []),
  ...(risk.value?.simulation?.warnings ?? []),
  ...(policy.value?.warnings ?? [])
]));
const riskClass = computed(() => {
  if (!risk.value) return '';
  return `is-${risk.value.level}`;
});
const policyClass = computed(() => policy.value ? `is-policy-${policy.value.level}` : '');
const rawPayloadOpen = computed(() => request.value?.kind !== 'signTransaction');

function approve() {
  if (!request.value) return;
  props.controller.approve(request.value.id);
}

function reject() {
  if (!request.value) return;
  props.controller.reject(request.value.id);
}

onMounted(() => {
  unsubscribe = props.controller.subscribe((next) => {
    request.value = next;
  });
});

onUnmounted(() => {
  unsubscribe?.();
  unsubscribe = null;
});
</script>

<template>
  <div v-if="request" class="hdw-approval-backdrop" role="presentation">
    <div class="hdw-approval-modal" role="dialog" aria-modal="true" :aria-label="title">
      <div class="hdw-approval-header">
        <div>
          <p class="hdw-label">Approval required</p>
          <h3 class="hdw-title">{{ title }}</h3>
        </div>
        <span class="hdw-badge">{{ request.kind }}</span>
      </div>

      <div class="hdw-approval-meta">
        <div>
          <span class="hdw-label">Account</span>
          <div class="hdw-strong">{{ request.account.name }}</div>
          <div class="hdw-mono hdw-muted">{{ request.account.address }}</div>
        </div>
        <div v-if="request.context?.origin || request.context?.name">
          <span class="hdw-label">Request source</span>
          <div class="hdw-strong">{{ request.context?.name ?? 'Connected app' }}</div>
          <div v-if="request.context?.origin" class="hdw-mono hdw-muted">{{ request.context.origin }}</div>
        </div>
      </div>

      <div v-if="risk || policy" class="hdw-risk-panel" :class="riskClass">
        <div class="hdw-risk-header">
          <div>
            <span class="hdw-label">Risk review</span>
            <strong>{{ risk?.summary ?? 'Policy review' }}</strong>
            <p v-if="risk" class="hdw-risk-note">{{ riskLevelLabel(risk.level) }}</p>
          </div>
          <span v-if="risk" class="hdw-risk-level">{{ risk.level }}</span>
        </div>
        <ul v-if="warnings.length" class="hdw-risk-list">
          <li v-for="warning in warnings" :key="warning">
            {{ warning }}
          </li>
        </ul>
      </div>

      <div v-if="reviewRows.length" class="hdw-review-panel">
        <span class="hdw-label">Transaction details</span>
        <dl class="hdw-review-grid">
          <template v-for="row in reviewRows" :key="`${row.label}-${row.value}`">
            <dt>{{ row.label }}</dt>
            <dd :class="{ 'hdw-mono': row.mono }" :title="row.title">{{ row.value }}</dd>
          </template>
        </dl>
      </div>

      <div v-if="policy" class="hdw-policy-panel" :class="policyClass">
        <div class="hdw-risk-header">
          <div>
            <span class="hdw-label">Wallet policy</span>
            <strong>{{ policy.reason ?? 'Policy decision attached' }}</strong>
          </div>
          <span class="hdw-risk-level">{{ policy.level }}</span>
        </div>
        <p v-if="policy?.level === 'warn'" class="hdw-risk-note">
          Wallet policy asks for extra review before approving this request.
        </p>
        <p v-else-if="policy?.level === 'deny'" class="hdw-risk-note">
          Wallet policy marked this request as denied.
        </p>
        <p v-if="policy.matchedRuleIds.length" class="hdw-risk-note">
          Matched rules: <span class="hdw-mono">{{ policy.matchedRuleIds.join(', ') }}</span>
        </p>
      </div>

      <div v-if="simulation" class="hdw-simulation-panel">
        <span class="hdw-label">Simulation</span>
        <div class="hdw-simulation-summary">
          <strong>{{ simulation.summary }}</strong>
          <span class="hdw-badge">{{ simulation.status }}</span>
        </div>

        <div v-if="simulation.balanceChanges?.length" class="hdw-change-list">
          <div
            v-for="change in simulation.balanceChanges"
            :key="`${change.address}-${change.asset}-${change.amount ?? ''}-${change.tokenId ?? ''}`"
            class="hdw-change-row"
            :class="`is-${change.direction}`"
          >
            <div>
              <span class="hdw-label">{{ balanceChangeDirectionLabel(change.direction) }}</span>
              <strong>{{ formatBalanceChange(change) }}</strong>
            </div>
            <span class="hdw-mono hdw-muted" :title="change.address">{{ shortAddress(change.address) }}</span>
          </div>
        </div>

        <div v-if="simulation.approvals?.length" class="hdw-permission-list">
          <span class="hdw-label">Spending permissions</span>
          <div
            v-for="approval in simulation.approvals"
            :key="`${approval.spender ?? approval.operator ?? ''}-${approval.amount ?? ''}-${approval.tokenId ?? ''}`"
            class="hdw-permission-row"
          >
            <strong>{{ formatPermissionApproval(approval) }}</strong>
            <span v-if="approval.spender || approval.operator" class="hdw-mono hdw-muted" :title="approval.spender ?? approval.operator">
              {{ shortAddress(approval.spender ?? approval.operator) }}
            </span>
          </div>
        </div>
      </div>

      <details class="hdw-raw-details" :open="rawPayloadOpen">
        <summary>{{ request.kind === 'signTransaction' ? 'Advanced raw transaction' : 'Payload' }}</summary>
        <pre class="hdw-code">{{ detail }}</pre>
      </details>

      <div class="hdw-actions hdw-actions-end">
        <button class="hdw-button" type="button" @click="reject">Reject</button>
        <button class="hdw-button hdw-button-primary" type="button" @click="approve">Approve</button>
      </div>
    </div>
  </div>
</template>
