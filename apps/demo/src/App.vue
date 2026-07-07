<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { HdWalletPanel, WalletApprovalModal, WalletConnectPanel } from '@hd-wallet/wallet-vue';
import { parseWalletLocalPairingUri } from '@hd-wallet/wallet-local-client';
import HostIntegrationPanel from './components/HostIntegrationPanel.vue';
import {
  approval,
  configureWalletConnection,
  currentWalletConnectionMode,
  announceDemoEip6963Provider,
  selectDemoChain,
  demoChainRegistry,
  rotateActiveLocalServiceToken,
  walletConnectController,
  type DemoWalletConnectionMode
} from './wallet';

const MODE_KEY = 'hd-wallet-demo-connection-mode';
const LOCAL_URL_KEY = 'hd-wallet-demo-local-service-url';
const LOCAL_TOKEN_KEY = 'hd-wallet-demo-local-service-token';
const DEFAULT_LOCAL_SERVICE_URL = 'http://127.0.0.1:37987';
const DEFAULT_LOCAL_SERVICE_TOKEN = 'wozijidetoken';

const walletMode = ref<DemoWalletConnectionMode>((localStorage.getItem(MODE_KEY) as DemoWalletConnectionMode | null) ?? 'local-service');
const localServiceUrl = ref(localStorage.getItem(LOCAL_URL_KEY) || DEFAULT_LOCAL_SERVICE_URL);
const localServiceToken = ref(localStorage.getItem(LOCAL_TOKEN_KEY) || DEFAULT_LOCAL_SERVICE_TOKEN);
const pairingUri = ref('');
const connectionStatus = ref('');
const connectionError = ref('');
const walletKey = ref(0);
const connecting = ref(false);

function applyPairingUri() {
  connectionError.value = '';
  try {
    const parsed = parseWalletLocalPairingUri(pairingUri.value);
    localServiceUrl.value = parsed.baseUrl;
    localServiceToken.value = parsed.token;
    walletMode.value = 'local-service';
    connectionStatus.value = 'Pairing URI applied. Click Apply mode to connect.';
  } catch (error) {
    connectionError.value = (error as { message?: string }).message ?? 'Invalid pairing URI.';
  }
}

async function rotateToken() {
  connecting.value = true;
  connectionError.value = '';
  connectionStatus.value = '';
  try {
    const token = await rotateActiveLocalServiceToken();
    localServiceToken.value = token;
    localStorage.setItem(LOCAL_TOKEN_KEY, token);
    connectionStatus.value = 'Local-service token rotated and saved in this demo config.';
  } catch (error) {
    connectionError.value = (error as { message?: string }).message ?? 'Unable to rotate token.';
  } finally {
    connecting.value = false;
  }
}

async function applyConnectionMode() {
  connecting.value = true;
  connectionError.value = '';
  connectionStatus.value = '';
  try {
    configureWalletConnection({
      mode: walletMode.value,
      localServiceUrl: localServiceUrl.value,
      localServiceToken: localServiceToken.value
    });
    localStorage.setItem(MODE_KEY, walletMode.value);
    localStorage.setItem(LOCAL_URL_KEY, localServiceUrl.value);
    localStorage.setItem(LOCAL_TOKEN_KEY, localServiceToken.value);
    if (walletMode.value === 'local-service') {
      await selectDemoChain(demoChainRegistry.selectedChain().id);
    }
    walletKey.value += 1;
    connectionStatus.value = walletMode.value === 'local-service'
      ? 'Connected to local-service. Wallet UI now uses HTTP/SSE client APIs.'
      : 'Using embedded SDK mode. Wallet UI runs in this browser process.';
  } catch (error) {
    connectionError.value = (error as { message?: string }).message ?? 'Unable to switch wallet connection.';
    walletMode.value = currentWalletConnectionMode();
  } finally {
    connecting.value = false;
  }
}

onMounted(() => {
  announceDemoEip6963Provider();
  void applyConnectionMode();
});
</script>

<template>
  <main class="demo-shell">
    <section class="demo-intro">
      <p class="demo-kicker">Embeddable wallet service</p>
      <h1>Embeddable EVM HD wallet service</h1>
      <p>
        This demo uses the Vue plugin, IndexedDB storage, a local approval queue, and host-owned chain/token registries.
        It starts with Ethereum and BSC Testnet, then lets the host add custom EVM chains and ERC20 assets without
        putting that metadata inside the encrypted wallet vault.
      </p>
    </section>

    <section class="connection-panel" aria-label="Wallet connection mode">
      <div>
        <p class="demo-kicker">Connection mode</p>
        <h2>Use this wallet as embedded SDK or local service</h2>
        <p>
          Embedded mode runs the service in this UI. Local-service mode connects the same Vue UI to a loopback daemon via
          HTTP/SSE, which is the integration shape other UI projects can reuse.
        </p>
      </div>
      <div class="connection-grid">
        <label class="connection-option">
          <input v-model="walletMode" type="radio" value="embedded" />
          Embedded SDK
        </label>
        <label class="connection-option">
          <input v-model="walletMode" type="radio" value="local-service" />
          Local service
        </label>
        <label class="connection-field connection-field-wide">
          Pairing URI
          <input v-model="pairingUri" :disabled="walletMode !== 'local-service'" placeholder="hd-wallet://pair?..." />
        </label>
        <label class="connection-field">
          Local service URL
          <input v-model="localServiceUrl" :disabled="walletMode !== 'local-service'" placeholder="http://127.0.0.1:37987" />
        </label>
        <label class="connection-field">
          Token
          <input v-model="localServiceToken" :disabled="walletMode !== 'local-service'" type="password" autocomplete="off" />
        </label>
      </div>
      <div class="connection-actions">
        <button class="connection-button" type="button" :disabled="connecting" @click="applyConnectionMode">
          {{ connecting ? 'Connecting…' : 'Apply mode' }}
        </button>
        <button class="connection-button is-secondary" type="button" :disabled="connecting || walletMode !== 'local-service' || !pairingUri" @click="applyPairingUri">
          Use pairing URI
        </button>
        <button class="connection-button is-secondary" type="button" :disabled="connecting || walletMode !== 'local-service'" @click="rotateToken">
          Rotate token
        </button>
        <span v-if="connectionStatus" class="connection-success">{{ connectionStatus }}</span>
        <span v-if="connectionError" class="connection-error">{{ connectionError }}</span>
      </div>
    </section>

    <section :key="walletKey" class="demo-layout" aria-label="HD Wallet demo playground">
      <div class="demo-wallet-column">
        <HdWalletPanel />
        <WalletConnectPanel class="demo-wallet-connect" :controller="walletConnectController" />
      </div>
      <HostIntegrationPanel />
    </section>
    <WalletApprovalModal :key="walletKey" :controller="approval" />
  </main>
</template>
