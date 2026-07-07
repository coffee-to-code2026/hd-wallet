<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';

type WalletConnectSessionProposal = {
  id: string;
  uri: string;
  pairingTopic: string;
  name: string;
  origin?: string;
  icon?: string;
  description?: string;
  chains: string[];
  methods: string[];
  events: string[];
  createdAt: number;
};

type WalletConnectSession = {
  topic: string;
  proposalId: string;
  name: string;
  origin?: string;
  icon?: string;
  description?: string;
  chains: string[];
  methods: string[];
  events: string[];
  connectedAt: number;
  expiry?: number;
};

type WalletConnectRequestRecord = {
  id: string | number;
  topic: string;
  method: string;
  chainId?: string;
  status: 'pending' | 'approved' | 'rejected' | 'responded' | 'failed';
  createdAt: number;
  updatedAt?: number;
  error?: string;
};

type WalletConnectPairingState = {
  status: 'idle' | 'pairing' | 'proposal' | 'approved' | 'rejected' | 'disconnected' | 'failed';
  error?: string;
  proposals: WalletConnectSessionProposal[];
  sessions: WalletConnectSession[];
  requests: WalletConnectRequestRecord[];
};

type WalletConnectPairingController = {
  getState(): WalletConnectPairingState;
  subscribe(listener: (state: WalletConnectPairingState) => void): () => void;
  pair(input: string): Promise<WalletConnectSessionProposal>;
  approve(proposalId: string): Promise<WalletConnectSession>;
  reject(proposalId: string): Promise<void>;
  disconnect(topic: string): Promise<void>;
};

const props = defineProps<{
  controller: WalletConnectPairingController;
}>();

const uri = ref('');
const state = ref<WalletConnectPairingState>(props.controller.getState());
const busy = ref('');
const message = ref('');
const error = ref('');
let unsubscribe: (() => void) | null = null;

const hasConnections = computed(() => state.value.proposals.length > 0 || state.value.sessions.length > 0);

function formatTopic(topic: string): string {
  return topic.length > 18 ? `${topic.slice(0, 10)}…${topic.slice(-6)}` : topic;
}

function formatTime(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(timestamp));
}

async function run(label: string, action: () => Promise<unknown>) {
  busy.value = label;
  error.value = '';
  message.value = '';
  try {
    await action();
  } catch (e) {
    error.value = (e as { message?: string }).message ?? 'WalletConnect action failed.';
  } finally {
    busy.value = '';
  }
}

async function pair() {
  await run('pair', async () => {
    const proposal = await props.controller.pair(uri.value);
    uri.value = '';
    message.value = `Pairing proposal received from ${proposal.name}.`;
  });
}

async function approve(proposal: WalletConnectSessionProposal) {
  await run(`approve-${proposal.id}`, async () => {
    const session = await props.controller.approve(proposal.id);
    message.value = `Approved ${session.name}. Session ${formatTopic(session.topic)} is active.`;
  });
}

async function reject(proposal: WalletConnectSessionProposal) {
  await run(`reject-${proposal.id}`, async () => {
    await props.controller.reject(proposal.id);
    message.value = `Rejected ${proposal.name}.`;
  });
}

async function disconnect(session: WalletConnectSession) {
  await run(`disconnect-${session.topic}`, async () => {
    await props.controller.disconnect(session.topic);
    message.value = `Disconnected ${session.name}.`;
  });
}

onMounted(() => {
  unsubscribe = props.controller.subscribe((next) => {
    state.value = next;
  });
});

onUnmounted(() => {
  unsubscribe?.();
  unsubscribe = null;
});
</script>

<template>
  <section class="hdw-root hdw-wc-panel" aria-label="WalletConnect pairing">
    <header class="hdw-wc-header">
      <div>
        <p class="hdw-kicker">WalletConnect</p>
        <h2>Pair dApps through the service boundary</h2>
        <p class="hdw-muted">
          Paste a WalletConnect v2 URI, review the proposal, then approve a session. A real WalletKit host can implement the same controller interface.
        </p>
      </div>
      <span class="hdw-wc-status" :class="`is-${state.status}`">{{ state.status }}</span>
    </header>

    <form class="hdw-wc-pair-form" @submit.prevent="pair">
      <label class="hdw-field hdw-wc-uri-field">
        Pairing URI
        <input v-model="uri" :disabled="!!busy" placeholder="wc:<topic>@2?relay-protocol=irn&symKey=..." spellcheck="false" />
      </label>
      <button class="hdw-button hdw-button-primary" type="submit" :disabled="!!busy || !uri.trim()">
        {{ busy === 'pair' ? 'Pairing…' : 'Pair' }}
      </button>
    </form>

    <p v-if="message" class="hdw-wc-success" role="status">{{ message }}</p>
    <p v-if="error || state.error" class="hdw-error" role="alert">{{ error || state.error }}</p>

    <section class="hdw-wc-section">
      <div class="hdw-wc-section-title">
        <h3>Pending proposals</h3>
        <span>{{ state.proposals.length }}</span>
      </div>
      <div v-if="state.proposals.length" class="hdw-wc-list">
        <article v-for="proposal in state.proposals" :key="proposal.id" class="hdw-wc-card">
          <div class="hdw-wc-main">
            <img v-if="proposal.icon" :src="proposal.icon" alt="" class="hdw-wc-icon" />
            <div>
              <strong>{{ proposal.name }}</strong>
              <small v-if="proposal.origin">{{ proposal.origin }}</small>
              <small>{{ formatTime(proposal.createdAt) }} · topic {{ formatTopic(proposal.pairingTopic) }}</small>
            </div>
          </div>
          <p v-if="proposal.description" class="hdw-muted">{{ proposal.description }}</p>
          <div class="hdw-wc-grid">
            <div>
              <span class="hdw-label">Chains</span>
              <small>{{ proposal.chains.join(', ') }}</small>
            </div>
            <div>
              <span class="hdw-label">Methods</span>
              <small>{{ proposal.methods.join(', ') }}</small>
            </div>
          </div>
          <div class="hdw-actions hdw-actions-end">
            <button class="hdw-button" type="button" :disabled="!!busy" @click="reject(proposal)">Reject</button>
            <button class="hdw-button hdw-button-primary" type="button" :disabled="!!busy" @click="approve(proposal)">Approve session</button>
          </div>
        </article>
      </div>
      <p v-else class="hdw-muted">No pending proposal. Pairing starts only after the host passes a WalletConnect URI into this controller.</p>
    </section>

    <section class="hdw-wc-section">
      <div class="hdw-wc-section-title">
        <h3>Active sessions</h3>
        <span>{{ state.sessions.length }}</span>
      </div>
      <div v-if="state.sessions.length" class="hdw-wc-list">
        <article v-for="session in state.sessions" :key="session.topic" class="hdw-wc-card">
          <div class="hdw-wc-main">
            <img v-if="session.icon" :src="session.icon" alt="" class="hdw-wc-icon" />
            <div>
              <strong>{{ session.name }}</strong>
              <small v-if="session.origin">{{ session.origin }}</small>
              <small>Connected {{ formatTime(session.connectedAt) }} · {{ formatTopic(session.topic) }}</small>
            </div>
          </div>
          <div class="hdw-wc-grid">
            <div>
              <span class="hdw-label">Approved chains</span>
              <small>{{ session.chains.join(', ') }}</small>
            </div>
            <div>
              <span class="hdw-label">Approved methods</span>
              <small>{{ session.methods.join(', ') }}</small>
            </div>
          </div>
          <div class="hdw-actions hdw-actions-end">
            <button class="hdw-button" type="button" :disabled="!!busy" @click="disconnect(session)">Disconnect</button>
          </div>
        </article>
      </div>
      <p v-else class="hdw-muted">No active WalletConnect session.</p>
    </section>

    <section class="hdw-wc-section">
      <div class="hdw-wc-section-title">
        <h3>Request history</h3>
        <span>{{ state.requests.length }}</span>
      </div>
      <div v-if="state.requests.length" class="hdw-wc-request-list">
        <article v-for="request in state.requests" :key="`${request.topic}-${request.id}`" class="hdw-wc-request-row">
          <div>
            <strong>{{ request.method }}</strong>
            <small>{{ request.chainId ?? 'no chain' }} · {{ formatTopic(request.topic) }} · {{ formatTime(request.createdAt) }}</small>
            <small v-if="request.error" class="hdw-wc-danger">{{ request.error }}</small>
          </div>
          <span class="hdw-wc-status" :class="`is-${request.status}`">{{ request.status }}</span>
        </article>
      </div>
      <p v-else class="hdw-muted">
        No session requests yet. When a WalletKit adapter forwards <code>session_request</code>, records can be attached to this controller.
      </p>
    </section>

    <p v-if="!hasConnections" class="hdw-wc-footnote">
      This component is optional: host apps can use the controller headlessly or replace the UI while keeping wallet-service as the signing boundary.
    </p>
  </section>
</template>
