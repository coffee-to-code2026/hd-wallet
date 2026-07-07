<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import PolicyAdminPanel from './PolicyAdminPanel.vue';
import {
  demoChainRegistry,
  demoTransactionExplorerUrl,
  demoTokenKey,
  demoTokenRegistry,
  formatUnits,
  formatWeiToEth,
  isRealDemoChain,
  isRealDemoToken,
  mockChainState,
  mockTokenState,
  parseEthToWei,
  parseUnits,
  readDemoErc20Metadata,
  registerDemoChainWithService,
  removeDemoChainWithTokens,
  refreshDemoTokenPrices,
  selectDemoChain,
  service,
  currentWalletConnectionMode,
  unregisterDemoChainWithService,
  validateDemoChainRpc,
  type DemoChainConfig,
  type DemoToken
} from '../wallet';
import type { WalletActivityKind, WalletActivityListInput, WalletActivityRecord, WalletActivityStatus } from '@hd-wallet/shared';

type AccountList = Awaited<ReturnType<typeof service.accounts.listAccounts>>;
type PublicAccount = NonNullable<Awaited<ReturnType<typeof service.accounts.selectedAccount>>>;
type DiscoveryResult = Awaited<ReturnType<typeof service.accounts.discoverHdAccounts>>;
type Address = `0x${string}`;

const initialized = ref(false);
const unlocked = ref(false);
const backedUp = ref(false);
const accounts = ref<AccountList>([]);
const selected = ref<PublicAccount | null>(null);
const selectedBalance = ref(0n);
const selectedNonce = ref(0);
const chains = ref<DemoChainConfig[]>(demoChainRegistry.listChains());
const selectedChain = ref<DemoChainConfig>(demoChainRegistry.selectedChain());
const tokens = ref<DemoToken[]>(demoTokenRegistry.listTokens(selectedChain.value.id));
const tokenBalances = ref<Record<string, bigint>>({});
const selectedTokenKey = ref(tokens.value[0] ? demoTokenKey(tokens.value[0]) : '');
const nativeReadError = ref('');
const priceStatus = ref('');
const priceError = ref('');
const busy = ref('');
const error = ref('');
const status = ref('');
const result = ref('');
const failedTokenLogos = ref<Record<string, true>>({});
const explorerLink = ref<{ url: string; chainName: string; hash: string } | null>(null);
const activityRecords = ref<WalletActivityRecord[]>([]);
const activityError = ref('');
const activityAccountScope = ref<'selected' | 'all'>('selected');
const activityChainScope = ref<'selected' | 'all'>('selected');
const activityKind = ref<WalletActivityKind | 'all'>('all');
const activityStatus = ref<WalletActivityStatus | 'all'>('all');
const activityLimit = ref('20');

const message = ref('hello from host app');
const transferTo = ref('0x00000000000000000000000000000000000000aa');
const transferAmount = ref('0.01');
const tokenTransferTo = ref('0x00000000000000000000000000000000000000bb');
const tokenTransferAmount = ref('10');
const tokenFaucetAmount = ref('1000');
const discoveryStart = ref('0');
const discoveryGapLimit = ref('3');
const discoveryMaxScan = ref('6');
const discovery = ref<DiscoveryResult | null>(null);

const activityKindOptions: Array<{ value: WalletActivityKind | 'all'; label: string }> = [
  { value: 'all', label: 'All activity' },
  { value: 'signMessage', label: 'Sign message' },
  { value: 'signTypedData', label: 'Sign typed data' },
  { value: 'signTransaction', label: 'Sign transaction' },
  { value: 'transferNative', label: 'Native transfer' },
  { value: 'transferToken', label: 'ERC20 transfer' },
  { value: 'sendTransaction', label: 'Provider tx' }
];

const activityStatusOptions: Array<{ value: WalletActivityStatus | 'all'; label: string }> = [
  { value: 'all', label: 'All statuses' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'signed', label: 'Signed' },
  { value: 'failed', label: 'Failed' }
];

const showChainForm = ref(false);
const editingChainId = ref<number | null>(null);
const chainForm = reactive({
  id: '',
  name: '',
  nativeSymbol: '',
  rpcUrl: '',
  blockExplorerUrl: '',
  testnet: true
});

const showTokenForm = ref(false);
const editingTokenKey = ref<string | null>(null);
const detectingToken = ref(false);
const tokenMetadataStatus = ref('');
const tokenMetadataError = ref('');
const tokenForm = reactive({
  address: '',
  symbol: '',
  decimals: '18',
  name: '',
  logoURI: ''
});

let unsubscribeService: (() => void) | null = null;
let unsubscribeChains: (() => void) | null = null;
let unsubscribeTokens: (() => void) | null = null;
let tokenPriceTimer: ReturnType<typeof setInterval> | null = null;
let tokenMetadataTimer: ReturnType<typeof setTimeout> | null = null;
let tokenMetadataRequestId = 0;
let refreshQueued = false;

const ready = computed(() => Boolean(unlocked.value && backedUp.value && selected.value));
const selectedToken = computed(() => tokens.value.find((token) => demoTokenKey(token) === selectedTokenKey.value) ?? tokens.value[0] ?? null);
const nativeBalanceLabel = computed(() => `${formatWeiToEth(selectedBalance.value)} ${selectedChain.value.nativeSymbol}`);
const chainModeLabel = computed(() => selectedChain.value.testnet ? 'testnet' : 'mainnet');
const localServiceMode = computed(() => currentWalletConnectionMode() === 'local-service');
const selectedChainIsReal = computed(() => isRealDemoChain(selectedChain.value));
const balanceSourceLabel = computed(() => selectedChainIsReal.value ? 'Real balance' : 'Mock balance');
const selectedTokenIsReal = computed(() => selectedToken.value ? isRealDemoToken(selectedToken.value) : selectedChainIsReal.value);
const selectedTokenBalanceSourceLabel = computed(() => selectedTokenIsReal.value ? 'Real token balance' : 'Mock token balance');
const tokenFormModeCopy = computed(() =>
  selectedChainIsReal.value
    ? 'Real chain: symbol, decimals, and name are read from the ERC20 contract through RPC before saving.'
    : 'Mock chain: enter token metadata manually; balances, faucet, and transfers stay in demo mock state.'
);
const chainFormModeCopy = computed(() =>
  localServiceMode.value
    ? 'Local-service mode requires an RPC URL. Save validates `eth_chainId` before storing the custom chain in host and daemon config.'
    : 'RPC URL is optional. If provided, Save validates `eth_chainId` against the Chain ID before storing the custom chain.'
);
const recoverableCandidates = computed(() =>
  discovery.value?.candidates.filter((candidate) => candidate.used && !candidate.alreadyAdded) ?? []
);
const nextMockCandidate = computed(() =>
  discovery.value?.candidates.find((candidate) => !candidate.used && !candidate.alreadyAdded) ?? null
);

function formatAddress(address: string) {
  return `${address.slice(0, 8)}…${address.slice(-6)}`;
}

function stringify(value: unknown): string {
  return JSON.stringify(
    value,
    (_key, next) => typeof next === 'bigint' ? `${next.toString()} wei` : next,
    2
  );
}

function normalizeAddress(input: string): Address {
  const value = input.trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(value)) {
    throw new Error('Recipient must be a 20-byte EVM address.');
  }
  return value as Address;
}

function isCompleteAddress(input: string): input is Address {
  return /^0x[a-fA-F0-9]{40}$/.test(input.trim());
}

function readPositiveInteger(input: string, field: string): number {
  const value = Number(input);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${field} must be a positive integer.`);
  return value;
}

function readInteger(input: string, fallback: number): number {
  const value = Number(input);
  if (!Number.isInteger(value) || value < 0) return fallback;
  return value;
}

function readHexQuantity(input: unknown): number {
  return typeof input === 'string' && /^0x[0-9a-fA-F]+$/.test(input)
    ? Number.parseInt(input, 16)
    : 0;
}

function tokenBalance(token: DemoToken): bigint {
  return tokenBalances.value[demoTokenKey(token)] ?? 0n;
}

function formatTokenBalance(token: DemoToken): string {
  return `${formatUnits(tokenBalance(token), token.decimals)} ${token.symbol}`;
}

function formatTokenPrice(token: DemoToken): string {
  if (typeof token.priceUsd === 'number' && Number.isFinite(token.priceUsd)) return `$${token.priceUsd.toLocaleString(undefined, { maximumFractionDigits: 6 })}`;
  if (token.coingeckoId) return `price source: ${token.coingeckoId}`;
  return 'no price source';
}

function tokenLogoSrc(token: DemoToken): string | undefined {
  return failedTokenLogos.value[demoTokenKey(token)] ? undefined : token.logoURI;
}

function tokenInitials(token: DemoToken): string {
  return token.symbol.slice(0, 3).toUpperCase();
}

function markTokenLogoFailed(token: DemoToken) {
  failedTokenLogos.value = {
    ...failedTokenLogos.value,
    [demoTokenKey(token)]: true
  };
}

async function refreshTokenPricesAction() {
  await runAction('token-prices', async () => {
    priceError.value = '';
    const priced = await refreshDemoTokenPrices(selectedChain.value.id);
    await refreshPublicState();
    priceStatus.value = `Token prices refreshed for ${priced.length} asset${priced.length === 1 ? '' : 's'}.`;
    return priced.map((token) => ({ symbol: token.symbol, priceUsd: token.priceUsd ?? null }));
  });
}

async function refreshTokenPricesQuietly() {
  try {
    await refreshDemoTokenPrices(selectedChain.value.id);
    await refreshPublicState();
    priceError.value = '';
    priceStatus.value = 'Token prices auto-refreshed.';
  } catch (e) {
    priceError.value = (e as { message?: string }).message ?? 'Token price refresh failed; cached prices are kept when available.';
  }
}

function tokenBalanceSourceLabel(token: DemoToken): string {
  return isRealDemoToken(token) ? 'Real token balance' : 'Mock token balance';
}

function readActivityLimit(): number {
  const parsed = Number(activityLimit.value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 20;
}

function activityFilterInput(): WalletActivityListInput {
  return {
    limit: readActivityLimit(),
    ...(activityAccountScope.value === 'selected' && selected.value ? { accountId: selected.value.id } : {}),
    ...(activityChainScope.value === 'selected' ? { chainId: selectedChain.value.id } : {}),
    ...(activityKind.value !== 'all' ? { kind: activityKind.value } : {}),
    ...(activityStatus.value !== 'all' ? { status: activityStatus.value } : {})
  };
}

function activityClearScope(): { accountId?: string; chainId?: number } {
  return {
    ...(activityAccountScope.value === 'selected' && selected.value ? { accountId: selected.value.id } : {}),
    ...(activityChainScope.value === 'selected' ? { chainId: selectedChain.value.id } : {})
  };
}

function activityChain(record: WalletActivityRecord): DemoChainConfig | null {
  if (record.chainId === undefined) return null;
  return chains.value.find((chain) => chain.id === record.chainId) ?? null;
}

function formatActivityTime(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(timestamp));
}

function activityKindLabel(kind: WalletActivityKind): string {
  return activityKindOptions.find((option) => option.value === kind)?.label ?? kind;
}

function activityStatusLabel(status: WalletActivityStatus): string {
  return activityStatusOptions.find((option) => option.value === status)?.label ?? status;
}

function formatActivityAmount(record: WalletActivityRecord): string {
  try {
    if (record.token && record.amount) {
      return `${formatUnits(BigInt(record.amount), record.token.decimals)} ${record.token.symbol}`;
    }
    if (record.transaction?.value && record.transaction.value !== '0') {
      const chain = activityChain(record);
      return `${formatWeiToEth(BigInt(record.transaction.value))} ${chain?.nativeSymbol ?? 'native'}`;
    }
  } catch {
    return '';
  }
  return '';
}

function activityExplorerUrl(record: WalletActivityRecord): string | null {
  if (!record.hash) return null;
  const chain = activityChain(record);
  return chain ? demoTransactionExplorerUrl(chain, record.hash) : null;
}

function confirmDanger(message: string): boolean {
  if (typeof globalThis.confirm !== 'function') return true;
  return globalThis.confirm(message);
}

function setTransactionExplorerLink(chain: DemoChainConfig, hash: `0x${string}`) {
  const url = demoTransactionExplorerUrl(chain, hash);
  explorerLink.value = url
    ? {
        url,
        chainName: chain.name,
        hash
      }
    : null;
}

async function runAction(label: string, action: () => Promise<unknown>) {
  busy.value = label;
  error.value = '';
  status.value = '';
  result.value = '';
  explorerLink.value = null;
  try {
    const output = await action();
    if (output !== undefined) result.value = typeof output === 'string' ? output : stringify(output);
  } catch (e) {
    error.value = (e as { message?: string }).message ?? 'Action failed.';
  } finally {
    busy.value = '';
  }
}

async function refreshActivity() {
  if (!unlocked.value) {
    activityRecords.value = [];
    activityError.value = '';
    return;
  }

  try {
    activityRecords.value = await service.activity.list(activityFilterInput());
    activityError.value = '';
  } catch (e) {
    activityRecords.value = [];
    activityError.value = (e as { message?: string }).message ?? 'Failed to read activity history.';
  }
}

async function refreshActivityAction() {
  await runAction('activity-refresh', async () => {
    await refreshActivity();
    if (activityError.value) throw new Error(activityError.value);
    status.value = `Loaded ${activityRecords.value.length} activity record${activityRecords.value.length === 1 ? '' : 's'}.`;
    return activityRecords.value;
  });
}

async function clearScopedActivity() {
  await runAction('activity-clear', async () => {
    const scope = activityClearScope();
    if (!confirmDanger('Clear activity history for the selected account/chain scope? This does not affect accounts or balances.')) {
      status.value = 'Activity clear cancelled.';
      return undefined;
    }
    await service.activity.clear(scope);
    await refreshActivity();
    status.value = 'Cleared activity for the selected account/chain scope.';
    return { cleared: scope };
  });
}

async function clearAllActivity() {
  await runAction('activity-clear-all', async () => {
    if (!confirmDanger('Clear all wallet activity history? This does not affect accounts, balances, or the encrypted wallet.')) {
      status.value = 'Activity clear cancelled.';
      return undefined;
    }
    await service.activity.clear();
    await refreshActivity();
    status.value = 'Cleared all wallet activity history.';
    return { cleared: 'all' };
  });
}

async function refreshTokenBalances() {
  if (!selected.value || !tokens.value.length) {
    tokenBalances.value = {};
    return;
  }

  const next: Record<string, bigint> = {};
  for (const token of tokens.value) {
    const balance = await service.tokens.getBalance({ accountId: selected.value.id, token });
    next[demoTokenKey(token)] = balance.balance;
  }
  tokenBalances.value = next;
}

async function refreshPublicState() {
  chains.value = demoChainRegistry.listChains();
  selectedChain.value = demoChainRegistry.selectedChain();
  tokens.value = demoTokenRegistry.listTokens(selectedChain.value.id);
  if (!tokens.value.some((token) => demoTokenKey(token) === selectedTokenKey.value)) {
    selectedTokenKey.value = tokens.value[0] ? demoTokenKey(tokens.value[0]) : '';
  }

  initialized.value = await service.auth.isInitialized();
  unlocked.value = await service.auth.isUnlocked();
  backedUp.value = await service.auth.isBackedUp();

  if (!unlocked.value) {
    accounts.value = [];
    selected.value = null;
    selectedBalance.value = 0n;
    selectedNonce.value = 0;
    tokenBalances.value = {};
    activityRecords.value = [];
    activityError.value = '';
    return;
  }

  accounts.value = await service.accounts.listAccounts();
  selected.value = await service.accounts.selectedAccount();
  if (selected.value) {
    nativeReadError.value = '';
    try {
      const balance = await service.chain.getBalance({
        accountId: selected.value.id,
        chainId: selectedChain.value.id
      });
      selectedBalance.value = balance.balance;
      const nonce = await service.provider.request<string>({
        method: 'eth_getTransactionCount',
        params: [selected.value.address, 'latest']
      });
      selectedNonce.value = readHexQuantity(nonce);
    } catch (e) {
      nativeReadError.value = (e as { message?: string }).message ?? 'Failed to read native balance.';
      selectedBalance.value = 0n;
      selectedNonce.value = 0;
    }
    await refreshTokenBalances();
  } else {
    nativeReadError.value = '';
    selectedBalance.value = 0n;
    selectedNonce.value = 0;
    tokenBalances.value = {};
  }
  await refreshActivity();
}

function scheduleRefresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  queueMicrotask(() => {
    refreshQueued = false;
    void refreshPublicState();
  });
}

function requireSelected(): PublicAccount {
  if (!ready.value || !selected.value) {
    throw new Error('Unlock the wallet and complete backup first.');
  }
  return selected.value;
}

function requireToken(): DemoToken {
  if (!selectedToken.value) throw new Error('Add or select an ERC20 token first.');
  return selectedToken.value;
}

async function chooseChain(chain: DemoChainConfig) {
  await runAction('select-chain', async () => {
    const active = await selectDemoChain(chain.id);
    discovery.value = null;
    await refreshPublicState();
    status.value = `Selected ${active.name}. Chain/token config remains in host storage, not the encrypted vault.`;
    return active;
  });
}

function startAddChain() {
  editingChainId.value = null;
  Object.assign(chainForm, {
    id: '',
    name: '',
    nativeSymbol: '',
    rpcUrl: '',
    blockExplorerUrl: '',
    testnet: true
  });
  showChainForm.value = true;
}

function startEditChain(chain: DemoChainConfig) {
  if (chain.builtin) return;
  editingChainId.value = chain.id;
  Object.assign(chainForm, {
    id: String(chain.id),
    name: chain.name,
    nativeSymbol: chain.nativeSymbol,
    rpcUrl: chain.rpcUrl ?? '',
    blockExplorerUrl: chain.blockExplorerUrl ?? '',
    testnet: Boolean(chain.testnet)
  });
  showChainForm.value = true;
}

async function saveChainForm() {
  await runAction('save-chain', async () => {
    if (localServiceMode.value && !chainForm.rpcUrl.trim()) {
      throw new Error('Local-service mode requires an RPC URL for custom chains. Switch to embedded mode for demo mock chains.');
    }
    const chainInput = {
      id: readPositiveInteger(chainForm.id, 'Chain ID'),
      name: chainForm.name,
      nativeSymbol: chainForm.nativeSymbol,
      rpcUrl: chainForm.rpcUrl,
      blockExplorerUrl: chainForm.blockExplorerUrl,
      testnet: chainForm.testnet
    };
    await validateDemoChainRpc({
      id: chainInput.id,
      name: chainInput.name.trim(),
      nativeSymbol: chainInput.nativeSymbol.trim(),
      rpcUrl: chainInput.rpcUrl.trim() || undefined,
      blockExplorerUrl: chainInput.blockExplorerUrl.trim() || undefined,
      testnet: chainInput.testnet || undefined
    });
    const chain = demoChainRegistry.saveCustomChain(chainInput);
    await registerDemoChainWithService(chain);
    showChainForm.value = false;
    editingChainId.value = null;
    await refreshPublicState();
    status.value = chain.rpcUrl
      ? `Saved custom chain ${chain.name}. RPC chain ID verified.`
      : `Saved custom chain ${chain.name} in mock mode.`;
    return chain;
  });
}

async function removeChain(chain: DemoChainConfig) {
  await runAction('remove-chain', async () => {
    if (chain.builtin) throw new Error('Built-in chains cannot be removed.');
    if (!confirmDanger(`Delete custom chain ${chain.name}? Custom tokens configured on this chain will also be removed.`)) {
      status.value = 'Chain deletion cancelled.';
      return undefined;
    }
    await unregisterDemoChainWithService(chain.id);
    const { removedTokenCount } = removeDemoChainWithTokens(chain.id);
    const active = await selectDemoChain(demoChainRegistry.selectedChain().id);
    if (editingChainId.value === chain.id) {
      editingChainId.value = null;
      showChainForm.value = false;
    }
    await refreshPublicState();
    status.value = removedTokenCount > 0
      ? `Removed ${chain.name} and ${removedTokenCount} custom token${removedTokenCount === 1 ? '' : 's'}. Active chain is ${active.name}.`
      : `Removed ${chain.name}. Active chain is ${active.name}.`;
    return { removed: chain.id, removedTokenCount, active };
  });
}

async function faucetSelected() {
  await runAction('faucet', async () => {
    const account = requireSelected();
    if (selectedChainIsReal.value) {
      throw new Error(`${selectedChain.value.name} is showing real balances. Use the official faucet instead of the demo mock faucet.`);
    }
    const balance = mockChainState.credit(account.address, undefined, selectedChain.value.id);
    await refreshPublicState();
    status.value = `Mock ${selectedChain.value.nativeSymbol} credited to ${account.name}.`;
    return {
      chainId: selectedChain.value.id,
      account: account.address,
      balance
    };
  });
}

async function readBalance() {
  await runAction('balance', async () => {
    requireSelected();
    const balance = await service.chain.getBalance({ chainId: selectedChain.value.id });
    selectedBalance.value = balance.balance;
    nativeReadError.value = '';
    status.value = `Refreshed ${selectedChain.value.nativeSymbol}: ${balanceSourceLabel.value}.`;
    return balance;
  });
}

async function transferNative() {
  await runAction('transfer-native', async () => {
    const account = requireSelected();
    const chain = selectedChain.value;
    const value = parseEthToWei(transferAmount.value);
    const sent = await service.chain.transferNative({
      to: normalizeAddress(transferTo.value),
      value,
      chainId: chain.id
    });
    if (!selectedChainIsReal.value) {
      mockChainState.recordTransfer(account.address, value, chain.id);
    }
    await refreshPublicState();
    setTransactionExplorerLink(chain, sent.hash);
    status.value = `${chain.nativeSymbol} transfer signed, approved, and submitted. Source: ${balanceSourceLabel.value}.`;
    return sent;
  });
}

function startAddToken() {
  editingTokenKey.value = null;
  clearTokenMetadataTimer();
  tokenMetadataStatus.value = '';
  tokenMetadataError.value = '';
  Object.assign(tokenForm, {
    address: '',
    symbol: '',
    decimals: '18',
    name: '',
    logoURI: ''
  });
  showTokenForm.value = true;
}

function startEditToken(token: DemoToken) {
  if (token.builtin) return;
  editingTokenKey.value = demoTokenKey(token);
  clearTokenMetadataTimer();
  tokenMetadataStatus.value = '';
  tokenMetadataError.value = '';
  Object.assign(tokenForm, {
    address: token.address,
    symbol: token.symbol,
    decimals: String(token.decimals),
    name: token.name ?? '',
    logoURI: token.logoURI ?? ''
  });
  showTokenForm.value = true;
}

function clearTokenMetadataTimer() {
  if (tokenMetadataTimer) clearTimeout(tokenMetadataTimer);
  tokenMetadataTimer = null;
}

async function readTokenMetadataIntoForm(source: 'auto' | 'manual') {
  if (!selectedChainIsReal.value) throw new Error('Mock chain requires manual token metadata.');
  const requestId = ++tokenMetadataRequestId;
  detectingToken.value = true;
  tokenMetadataError.value = '';
  tokenMetadataStatus.value = source === 'auto'
    ? `Reading ERC20 metadata from ${selectedChain.value.name}…`
    : '';

  try {
    const detected = await readDemoErc20Metadata({
      chainId: selectedChain.value.id,
      address: normalizeAddress(tokenForm.address)
    });
    if (requestId !== tokenMetadataRequestId) return detected;
    Object.assign(tokenForm, {
      address: detected.address,
      symbol: detected.symbol,
      decimals: String(detected.decimals),
      name: detected.name ?? '',
      logoURI: tokenForm.logoURI
    });
    tokenMetadataStatus.value = `Detected ${detected.symbol} metadata from ${selectedChain.value.name}.`;
    return detected;
  } catch (e) {
    if (requestId === tokenMetadataRequestId) {
      tokenMetadataError.value = (e as { message?: string }).message ?? 'Failed to read ERC20 metadata.';
      tokenMetadataStatus.value = '';
    }
    throw e;
  } finally {
    if (requestId === tokenMetadataRequestId) detectingToken.value = false;
  }
}

function scheduleTokenMetadataAutoDetect() {
  clearTokenMetadataTimer();
  tokenMetadataError.value = '';
  tokenMetadataStatus.value = '';

  if (!showTokenForm.value || editingTokenKey.value !== null || !selectedChainIsReal.value || !isCompleteAddress(tokenForm.address)) {
    return;
  }

  tokenMetadataTimer = setTimeout(() => {
    void readTokenMetadataIntoForm('auto').catch(() => undefined);
  }, 450);
}

async function detectTokenMetadata() {
  clearTokenMetadataTimer();
  await runAction('detect-token', async () => {
    const detected = await readTokenMetadataIntoForm('manual');
    status.value = `Detected ${detected.symbol} metadata from ${selectedChain.value.name}.`;
    return detected;
  });
}

async function saveTokenForm() {
  clearTokenMetadataTimer();
  await runAction('save-token', async () => {
    const address = normalizeAddress(tokenForm.address);
    let inputToken: Parameters<typeof demoTokenRegistry.saveCustomToken>[0] = {
      chainId: selectedChain.value.id,
      address,
      symbol: tokenForm.symbol,
      decimals: readInteger(tokenForm.decimals, 18),
      name: tokenForm.name,
      logoURI: tokenForm.logoURI
    };

    if (selectedChainIsReal.value) {
      detectingToken.value = true;
      try {
        const detected = await readDemoErc20Metadata({
          chainId: selectedChain.value.id,
          address
        });
        inputToken = {
          ...detected,
          logoURI: tokenForm.logoURI
        };
        Object.assign(tokenForm, {
          address: detected.address,
          symbol: detected.symbol,
          decimals: String(detected.decimals),
          name: detected.name ?? '',
          logoURI: tokenForm.logoURI
        });
        tokenMetadataStatus.value = `Verified ${detected.symbol} metadata from ${selectedChain.value.name}.`;
        tokenMetadataError.value = '';
      } finally {
        detectingToken.value = false;
      }
    }

    const token = demoTokenRegistry.saveCustomToken(inputToken);
    selectedTokenKey.value = demoTokenKey(token);
    showTokenForm.value = false;
    editingTokenKey.value = null;
    await refreshPublicState();
    status.value = `Saved custom token ${token.symbol} on ${selectedChain.value.name}. Source: ${tokenBalanceSourceLabel(token)}.`;
    return token;
  });
}

async function removeToken(token: DemoToken) {
  await runAction('remove-token', async () => {
    if (token.builtin) throw new Error('Built-in tokens cannot be removed.');
    if (!confirmDanger(`Delete custom token ${token.symbol}? This only removes host metadata and does not move funds.`)) {
      status.value = 'Token deletion cancelled.';
      return undefined;
    }
    demoTokenRegistry.removeCustomToken(token);
    if (editingTokenKey.value === demoTokenKey(token)) {
      editingTokenKey.value = null;
      showTokenForm.value = false;
    }
    await refreshPublicState();
    status.value = `Removed custom token ${token.symbol}.`;
    return { removed: demoTokenKey(token) };
  });
}

watch(
  () => [
    showTokenForm.value,
    editingTokenKey.value,
    selectedChain.value.id,
    selectedChainIsReal.value,
    tokenForm.address
  ] as const,
  scheduleTokenMetadataAutoDetect
);

async function refreshSelectedTokenBalance() {
  await runAction('token-balance', async () => {
    const account = requireSelected();
    const token = requireToken();
    const balance = await service.tokens.getBalance({ accountId: account.id, token });
    tokenBalances.value = {
      ...tokenBalances.value,
      [demoTokenKey(token)]: balance.balance
    };
    status.value = `Refreshed ${token.symbol}: ${tokenBalanceSourceLabel(token)}.`;
    return balance;
  });
}

async function faucetSelectedToken() {
  await runAction('token-faucet', async () => {
    const account = requireSelected();
    const token = requireToken();
    if (isRealDemoToken(token)) {
      throw new Error(`${token.symbol} is showing a real on-chain token balance. Use an official token source instead of the demo mock faucet.`);
    }
    const amount = parseUnits(tokenFaucetAmount.value, token.decimals);
    const balance = mockTokenState.credit(token, account.address, amount);
    await refreshPublicState();
    status.value = `Mock ${token.symbol} credited to ${account.name}.`;
    return {
      chainId: token.chainId,
      token: token.symbol,
      account: account.address,
      balance
    };
  });
}

async function transferToken() {
  await runAction('token-transfer', async () => {
    const account = requireSelected();
    const token = requireToken();
    const chain = selectedChain.value;
    const amount = parseUnits(tokenTransferAmount.value, token.decimals);
    const sent = await service.tokens.transfer({
      token,
      to: normalizeAddress(tokenTransferTo.value),
      amount,
      chainId: chain.id
    });
    if (!isRealDemoToken(token)) {
      mockTokenState.recordTransfer(token, account.address, amount);
    }
    await refreshPublicState();
    setTransactionExplorerLink(chain, sent.hash);
    status.value = `${token.symbol} transfer encoded as ERC20 transfer(), approved, and submitted. Source: ${tokenBalanceSourceLabel(token)}.`;
    return sent;
  });
}

async function signMessage() {
  await runAction('sign-message', async () => {
    requireSelected();
    const signature = await service.sign.signMessage({ message: message.value });
    status.value = 'Message signature approved and created.';
    return { signature };
  });
}

async function signTypedData() {
  await runAction('sign-typed-data', async () => {
    requireSelected();
    const signature = await service.sign.signTypedData({
      domain: {
        name: 'HD Wallet Demo',
        version: '1',
        chainId: selectedChain.value.id
      },
      primaryType: 'DemoAction',
      types: {
        DemoAction: [
          { name: 'action', type: 'string' },
          { name: 'issuedAt', type: 'string' }
        ]
      },
      message: {
        action: `host typed-data smoke on ${selectedChain.value.name}`,
        issuedAt: new Date().toISOString()
      }
    });
    status.value = 'Typed-data signature approved and created.';
    return { signature };
  });
}

async function discoverAccounts() {
  await runAction('discover', async () => {
    requireSelected();
    const discovered = await service.accounts.discoverHdAccounts({
      startIndex: readInteger(discoveryStart.value, 0),
      gapLimit: Math.max(1, readInteger(discoveryGapLimit.value, 3)),
      maxScan: Math.max(1, readInteger(discoveryMaxScan.value, 6))
    });
    discovery.value = discovered;
    status.value = `Discovery scanned derived public addresses. Source: ${balanceSourceLabel.value}.`;
    return discovered;
  });
}

async function markDiscoveredCandidateUsed() {
  await runAction('mark-discovered', async () => {
    if (selectedChainIsReal.value) throw new Error('Mock-used marking is only available for mock chains.');
    const candidate = nextMockCandidate.value;
    if (!candidate) throw new Error('Scan first; no unused recoverable candidate is available.');
    mockChainState.markUsed(candidate.address, {
      balance: parseEthToWei('0.25'),
      txCount: 1,
      chainId: selectedChain.value.id
    });
    status.value = `Mock chain marked HD index ${candidate.hdIndex} as used. Rescan to make it recoverable.`;
    return {
      hdIndex: candidate.hdIndex,
      address: candidate.address,
      balance: mockChainState.getBalance(candidate.address, selectedChain.value.id)
    };
  });
}

async function recoverDiscovered() {
  await runAction('recover-discovered', async () => {
    const hdIndexes = recoverableCandidates.value.map((candidate) => candidate.hdIndex);
    if (!hdIndexes.length) throw new Error('No used, not-yet-added HD accounts to recover.');
    const recovered = await service.accounts.recoverHdAccounts({ hdIndexes });
    discovery.value = null;
    await refreshPublicState();
    status.value = 'Recovered mock-used HD accounts through the public account API.';
    return recovered;
  });
}

onMounted(() => {
  void refreshPublicState();
  void refreshTokenPricesQuietly();
  tokenPriceTimer = setInterval(() => {
    void refreshTokenPricesQuietly();
  }, 5 * 60_000);
  unsubscribeService = service.events.subscribe(scheduleRefresh);
  unsubscribeChains = demoChainRegistry.subscribe(scheduleRefresh);
  unsubscribeTokens = demoTokenRegistry.subscribe(scheduleRefresh);
});

onUnmounted(() => {
  unsubscribeService?.();
  unsubscribeChains?.();
  unsubscribeTokens?.();
  if (tokenPriceTimer) clearInterval(tokenPriceTimer);
  unsubscribeService = null;
  unsubscribeChains = null;
  unsubscribeTokens = null;
  tokenPriceTimer = null;
  clearTokenMetadataTimer();
  tokenMetadataRequestId += 1;
});
</script>

<template>
  <aside class="host-panel" aria-label="Host product wallet modules">
    <header class="host-header">
      <div>
        <p class="host-kicker">Host product wallet</p>
        <h2>Service APIs, custom chains, and ERC20 assets</h2>
      </div>
      <button class="host-button" type="button" :disabled="!!busy" @click="refreshPublicState">
        Refresh
      </button>
    </header>

    <p class="host-copy">
      This side behaves like a host app. It owns chain and token metadata in host storage, while account secrets,
      signing, approval, and transfer construction stay behind the wallet service boundary.
    </p>

    <dl class="host-state">
      <div>
        <dt>Initialized</dt>
        <dd>{{ initialized ? 'yes' : 'no' }}</dd>
      </div>
      <div>
        <dt>Unlocked</dt>
        <dd>{{ unlocked ? 'yes' : 'no' }}</dd>
      </div>
      <div>
        <dt>Backed up</dt>
        <dd>{{ backedUp ? 'yes' : 'no' }}</dd>
      </div>
      <div>
        <dt>Accounts</dt>
        <dd>{{ accounts.length }}</dd>
      </div>
    </dl>

    <section class="host-selected" aria-label="Account and security state">
      <div class="host-section-title">
        <h3>Account / Security</h3>
        <span>public state only</span>
      </div>
      <template v-if="selected">
        <span class="host-label">Selected account</span>
        <strong>{{ selected.name }}</strong>
        <code>{{ selected.address }}</code>
        <span>{{ nativeBalanceLabel }} · nonce {{ selectedNonce }} · {{ balanceSourceLabel }}</span>
        <small v-if="nativeReadError" class="host-inline-error">{{ nativeReadError }}</small>
      </template>
      <p v-else>No selected public account. Create or unlock one in the wallet panel.</p>
    </section>

    <p v-if="!ready" class="host-note" role="status">
      Create/unlock the wallet and finish the backup gate to exercise host APIs.
    </p>

    <section class="host-section">
      <div class="host-section-title">
        <h3>Chain / Native asset</h3>
        <span>{{ selectedChain.name }} · chain {{ selectedChain.id }} · {{ chainModeLabel }}</span>
      </div>

      <div class="host-chain-card">
        <div>
          <span class="host-label">Selected chain</span>
          <strong>{{ selectedChain.name }}</strong>
          <small>{{ selectedChain.nativeSymbol }} native asset · {{ balanceSourceLabel }}</small>
        </div>
        <div class="host-badge-stack">
          <span class="host-badge" :class="{ 'is-muted': !selectedChain.builtin }">
            {{ selectedChain.builtin ? 'built-in' : 'custom' }}
          </span>
          <span class="host-badge" :class="{ 'is-muted': !selectedChainIsReal }">
            {{ balanceSourceLabel }}
          </span>
        </div>
      </div>

      <div class="host-list">
        <article
          v-for="chain in chains"
          :key="chain.id"
          class="host-row"
          :class="{ 'is-selected': chain.id === selectedChain.id }"
        >
          <div>
            <strong>{{ chain.name }}</strong>
            <small>chain {{ chain.id }} · {{ chain.nativeSymbol }} · {{ chain.testnet ? 'testnet' : 'mainnet' }}</small>
          </div>
          <span class="host-badge" :class="{ 'is-muted': !chain.builtin }">
            {{ chain.builtin ? 'built-in' : 'custom' }}
          </span>
          <span class="host-badge" :class="{ 'is-muted': !isRealDemoChain(chain) }">
            {{ isRealDemoChain(chain) ? 'Real balance' : 'Mock balance' }}
          </span>
          <div class="host-row-actions">
            <button class="host-button" type="button" :disabled="!!busy || chain.id === selectedChain.id" @click="chooseChain(chain)">
              Select
            </button>
            <button class="host-button" type="button" :disabled="!!busy || chain.builtin" @click="startEditChain(chain)">
              Edit
            </button>
            <button class="host-button" type="button" :disabled="!!busy || chain.builtin" @click="removeChain(chain)">
              Delete
            </button>
          </div>
        </article>
      </div>

      <div class="host-actions">
        <button class="host-button" type="button" :disabled="!!busy" @click="startAddChain">
          Add custom chain
        </button>
      </div>

      <form v-if="showChainForm" class="host-form" @submit.prevent="saveChainForm">
        <div class="host-form-head">
          <strong>{{ editingChainId === null ? 'Add custom EVM chain' : 'Edit custom EVM chain' }}</strong>
          <button class="host-link-button" type="button" @click="showChainForm = false">Cancel</button>
        </div>
        <div class="host-form-grid">
          <label class="host-field">
            Chain ID
            <input v-model="chainForm.id" inputmode="numeric" :disabled="editingChainId !== null" />
          </label>
          <label class="host-field">
            Name
            <input v-model="chainForm.name" placeholder="My EVM Chain" />
          </label>
          <label class="host-field">
            Native symbol
            <input v-model="chainForm.nativeSymbol" placeholder="ETH" />
          </label>
          <label class="host-field">
            RPC URL
            <input v-model="chainForm.rpcUrl" placeholder="https://..." />
          </label>
          <label class="host-field">
            Explorer URL
            <input v-model="chainForm.blockExplorerUrl" placeholder="https://..." />
          </label>
          <label class="host-checkbox">
            <input v-model="chainForm.testnet" type="checkbox" />
            Testnet
          </label>
        </div>
        <p class="host-note">{{ chainFormModeCopy }}</p>
        <button class="host-button host-button-primary" type="submit" :disabled="!!busy">
          Save chain
        </button>
      </form>

      <div class="host-actions">
        <button class="host-button" type="button" :disabled="!ready || !!busy || selectedChainIsReal" @click="faucetSelected">
          {{ selectedChainIsReal ? 'Use official faucet' : `Faucet mock ${selectedChain.nativeSymbol}` }}
        </button>
        <button class="host-button" type="button" :disabled="!ready || !!busy" @click="readBalance">
          Refresh {{ selectedChain.nativeSymbol }} balance
        </button>
      </div>

      <div class="host-transfer-grid">
        <label class="host-field">
          Native transfer to
          <input v-model="transferTo" spellcheck="false" />
        </label>
        <label class="host-field">
          Amount ({{ selectedChain.nativeSymbol }})
          <input v-model="transferAmount" inputmode="decimal" />
        </label>
        <button class="host-button host-button-primary" type="button" :disabled="!ready || !!busy" @click="transferNative">
          Transfer native
        </button>
      </div>
    </section>

    <section class="host-section">
      <div class="host-section-title">
        <h3>Tokens / ERC20 assets</h3>
        <span>{{ tokens.length }} tokens on {{ selectedChain.name }}</span>
      </div>

      <div v-if="tokens.length" class="host-list">
        <article
          v-for="token in tokens"
          :key="demoTokenKey(token)"
          class="host-row"
          :class="{ 'is-selected': demoTokenKey(token) === demoTokenKey(selectedToken ?? token) }"
        >
          <div class="host-token-main">
            <img v-if="tokenLogoSrc(token)" :src="tokenLogoSrc(token)" alt="" class="host-token-logo" @error="markTokenLogoFailed(token)" />
            <span v-else class="host-token-logo host-token-logo-fallback">{{ tokenInitials(token) }}</span>
            <div>
              <strong>{{ token.symbol }}</strong>
              <small>{{ token.name ?? 'ERC20 token' }} · {{ formatAddress(token.address) }} · {{ token.decimals }} decimals</small>
              <small>{{ formatTokenPrice(token) }}</small>
              <small v-if="ready">{{ formatTokenBalance(token) }} · {{ tokenBalanceSourceLabel(token) }}</small>
            </div>
          </div>
          <span class="host-badge" :class="{ 'is-muted': !token.builtin }">
            {{ token.builtin ? 'built-in' : 'custom' }}
          </span>
          <span class="host-badge" :class="{ 'is-muted': !isRealDemoToken(token) }">
            {{ tokenBalanceSourceLabel(token) }}
          </span>
          <div class="host-row-actions">
            <button class="host-button" type="button" :disabled="!!busy" @click="selectedTokenKey = demoTokenKey(token)">
              Select
            </button>
            <button class="host-button" type="button" :disabled="!!busy || token.builtin" @click="startEditToken(token)">
              Edit
            </button>
            <button class="host-button" type="button" :disabled="!!busy || token.builtin" @click="removeToken(token)">
              Delete
            </button>
          </div>
        </article>
      </div>
      <p v-else class="host-note">No token configured for this chain yet. Add a custom ERC20 token below.</p>

      <div class="host-actions">
        <button class="host-button" type="button" :disabled="!!busy" @click="startAddToken">
          Add custom token
        </button>
        <button class="host-button" type="button" :disabled="!!busy || !tokens.length" @click="refreshTokenPricesAction">
          Refresh token prices
        </button>
      </div>
      <p v-if="priceStatus" class="host-note">{{ priceStatus }}</p>
      <p v-if="priceError" class="host-inline-error">{{ priceError }}</p>

      <form v-if="showTokenForm" class="host-form" @submit.prevent="saveTokenForm">
        <div class="host-form-head">
          <strong>{{ editingTokenKey === null ? 'Add ERC20 token' : 'Edit ERC20 token' }}</strong>
          <button class="host-link-button" type="button" @click="showTokenForm = false">Cancel</button>
        </div>
        <div class="host-form-grid">
          <label class="host-field host-field-wide">
            Contract address
            <input v-model="tokenForm.address" spellcheck="false" :disabled="editingTokenKey !== null" />
          </label>
          <label class="host-field">
            Symbol
            <input v-model="tokenForm.symbol" placeholder="USDC" :disabled="selectedChainIsReal" />
          </label>
          <label class="host-field">
            Decimals
            <input v-model="tokenForm.decimals" inputmode="numeric" :disabled="selectedChainIsReal" />
          </label>
          <label class="host-field host-field-wide">
            Name
            <input v-model="tokenForm.name" placeholder="USD Coin" :disabled="selectedChainIsReal" />
          </label>
          <label class="host-field host-field-wide">
            Logo URI
            <input v-model="tokenForm.logoURI" placeholder="https://.../logo.png" />
          </label>
        </div>
        <p class="host-note">{{ tokenFormModeCopy }}</p>
        <p v-if="tokenMetadataStatus" class="host-note">{{ tokenMetadataStatus }}</p>
        <p v-if="tokenMetadataError" class="host-inline-error">{{ tokenMetadataError }}</p>
        <div class="host-actions">
          <button
            class="host-button"
            type="button"
            :disabled="!!busy || detectingToken || !selectedChainIsReal || !tokenForm.address.trim()"
            @click="detectTokenMetadata"
          >
            {{ selectedChainIsReal ? (detectingToken ? 'Detecting…' : 'Detect token') : 'Manual metadata' }}
          </button>
          <button class="host-button host-button-primary" type="submit" :disabled="!!busy || detectingToken">
            Save token
          </button>
        </div>
      </form>

      <div v-if="selectedToken" class="host-chain-card">
        <div class="host-token-main">
          <img v-if="tokenLogoSrc(selectedToken)" :src="tokenLogoSrc(selectedToken)" alt="" class="host-token-logo" @error="markTokenLogoFailed(selectedToken)" />
          <span v-else class="host-token-logo host-token-logo-fallback">{{ tokenInitials(selectedToken) }}</span>
          <div>
          <span class="host-label">Selected token</span>
          <strong>{{ selectedToken.symbol }}</strong>
          <small>{{ selectedToken.address }} · {{ selectedTokenBalanceSourceLabel }} · {{ formatTokenPrice(selectedToken) }}</small>
          </div>
        </div>
        <span>{{ ready ? formatTokenBalance(selectedToken) : 'locked' }}</span>
      </div>

      <div class="host-transfer-grid">
        <label class="host-field">
          Token faucet amount
          <input v-model="tokenFaucetAmount" inputmode="decimal" />
        </label>
        <button class="host-button" type="button" :disabled="!ready || !!busy || !selectedToken || selectedTokenIsReal" @click="faucetSelectedToken">
          {{ selectedTokenIsReal ? 'Use official token source' : 'Faucet mock token' }}
        </button>
        <button class="host-button" type="button" :disabled="!ready || !!busy || !selectedToken" @click="refreshSelectedTokenBalance">
          Read token balance
        </button>
      </div>

      <div class="host-transfer-grid">
        <label class="host-field">
          ERC20 transfer to
          <input v-model="tokenTransferTo" spellcheck="false" />
        </label>
        <label class="host-field">
          Amount ({{ selectedToken?.symbol ?? 'token' }})
          <input v-model="tokenTransferAmount" inputmode="decimal" />
        </label>
        <button class="host-button host-button-primary" type="button" :disabled="!ready || !!busy || !selectedToken" @click="transferToken">
          Transfer ERC20
        </button>
      </div>
    </section>

    <section class="host-section">
      <div class="host-section-title">
        <h3>Approval / Signing</h3>
        <span>FIFO approval modal</span>
      </div>
      <label class="host-field">
        Message
        <textarea v-model="message" rows="3" />
      </label>
      <div class="host-actions">
        <button class="host-button host-button-primary" type="button" :disabled="!ready || !!busy" @click="signMessage">
          Sign message
        </button>
        <button class="host-button" type="button" :disabled="!ready || !!busy" @click="signTypedData">
          Sign typed data
        </button>
      </div>
    </section>

    <PolicyAdminPanel />

    <section class="host-section">
      <div class="host-section-title">
        <h3>Activity history</h3>
        <span>encrypted service index</span>
      </div>

      <div class="host-activity-filters">
        <label class="host-field">
          Account
          <select v-model="activityAccountScope" :disabled="!unlocked || !!busy" @change="refreshActivity">
            <option value="selected">Selected account</option>
            <option value="all">All accounts</option>
          </select>
        </label>
        <label class="host-field">
          Chain
          <select v-model="activityChainScope" :disabled="!unlocked || !!busy" @change="refreshActivity">
            <option value="selected">Selected chain</option>
            <option value="all">All chains</option>
          </select>
        </label>
        <label class="host-field">
          Kind
          <select v-model="activityKind" :disabled="!unlocked || !!busy" @change="refreshActivity">
            <option v-for="option in activityKindOptions" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </select>
        </label>
        <label class="host-field">
          Status
          <select v-model="activityStatus" :disabled="!unlocked || !!busy" @change="refreshActivity">
            <option v-for="option in activityStatusOptions" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </select>
        </label>
        <label class="host-field">
          Limit
          <input v-model="activityLimit" inputmode="numeric" :disabled="!unlocked || !!busy" @change="refreshActivity" />
        </label>
      </div>

      <div class="host-actions">
        <button class="host-button" type="button" :disabled="!unlocked || !!busy" @click="refreshActivityAction">
          Refresh activity
        </button>
        <button class="host-button" type="button" :disabled="!unlocked || !!busy" @click="clearScopedActivity">
          Clear selected scope
        </button>
        <button class="host-button" type="button" :disabled="!unlocked || !!busy" @click="clearAllActivity">
          Clear all
        </button>
      </div>

      <p v-if="activityError" class="host-inline-error">{{ activityError }}</p>
      <p v-else-if="!unlocked" class="host-note">Unlock the wallet to read encrypted activity history.</p>
      <p v-else-if="!activityRecords.length" class="host-note">No activity matches the current filters yet.</p>

      <div v-else class="host-activity-list">
        <article v-for="record in activityRecords" :key="record.id" class="host-activity-row">
          <div class="host-activity-main">
            <strong>{{ record.summary }}</strong>
            <small>
              {{ formatActivityTime(record.createdAt) }}
              · {{ record.account.name }} {{ formatAddress(record.account.address) }}
              <template v-if="activityChain(record)"> · {{ activityChain(record)?.name }}</template>
            </small>
            <small v-if="formatActivityAmount(record)">{{ formatActivityAmount(record) }}</small>
            <small v-if="record.error" class="host-activity-error">
              {{ record.error.code ? `${record.error.code}: ` : '' }}{{ record.error.message }}
            </small>
            <a
              v-if="activityExplorerUrl(record)"
              :href="activityExplorerUrl(record) ?? undefined"
              target="_blank"
              rel="noreferrer"
            >
              View transaction
            </a>
          </div>
          <div class="host-badge-stack">
            <span class="host-badge">{{ activityKindLabel(record.kind) }}</span>
            <span class="host-badge" :class="{ 'is-muted': record.status === 'signed', 'is-danger': record.status === 'failed' }">
              {{ activityStatusLabel(record.status) }}
            </span>
          </div>
        </article>
      </div>
    </section>

    <section class="host-section">
      <div class="host-section-title">
        <h3>HD discovery</h3>
        <span>selected chain public preview</span>
      </div>
      <div class="host-discovery-form">
        <label class="host-field">
          Start index
          <input v-model="discoveryStart" inputmode="numeric" />
        </label>
        <label class="host-field">
          Gap
          <input v-model="discoveryGapLimit" inputmode="numeric" />
        </label>
        <label class="host-field">
          Max scan
          <input v-model="discoveryMaxScan" inputmode="numeric" />
        </label>
      </div>
      <div class="host-actions">
        <button class="host-button" type="button" :disabled="!ready || !!busy" @click="discoverAccounts">
          Scan
        </button>
        <button class="host-button" type="button" :disabled="!ready || !!busy || selectedChainIsReal || !nextMockCandidate" @click="markDiscoveredCandidateUsed">
          Mark next as mock used
        </button>
        <button class="host-button host-button-primary" type="button" :disabled="!ready || !!busy || !recoverableCandidates.length" @click="recoverDiscovered">
          Recover used
        </button>
      </div>

      <div v-if="discovery" class="host-discovery-list">
        <div
          v-for="candidate in discovery.candidates"
          :key="candidate.hdIndex"
          class="host-discovery-row"
          :class="{ 'is-used': candidate.used }"
        >
          <strong>#{{ candidate.hdIndex }}</strong>
          <code>{{ formatAddress(candidate.address) }}</code>
          <span>{{ candidate.used ? 'used' : 'empty' }}</span>
          <span>{{ candidate.alreadyAdded ? 'added' : 'new' }}</span>
        </div>
      </div>
    </section>

    <p v-if="status" class="host-success" role="status">{{ status }}</p>
    <p v-if="explorerLink" class="host-explorer-link">
      <a :href="explorerLink.url" target="_blank" rel="noreferrer">
        View transaction on {{ explorerLink.chainName }} explorer
      </a>
    </p>
    <p v-if="error" class="host-error" role="alert">{{ error }}</p>

    <pre v-if="result" class="host-result">{{ result }}</pre>
  </aside>
</template>

<style scoped>
.host-panel {
  display: grid;
  gap: 16px;
  align-self: start;
  border: 1px solid var(--hdw-border);
  border-radius: 14px;
  background: var(--hdw-bg);
  color: var(--hdw-ink);
  padding: 22px;
}

.host-header,
.host-section-title,
.host-actions,
.host-row-actions,
.host-form-head {
  display: flex;
  gap: 12px;
}

.host-header,
.host-section-title,
.host-form-head {
  align-items: flex-start;
  justify-content: space-between;
}

.host-header h2,
.host-section h3 {
  margin: 0;
  line-height: 1.25;
}

.host-header h2 {
  font-size: 1.15rem;
}

.host-kicker,
.host-label {
  margin: 0 0 4px;
  color: var(--hdw-primary);
  font-size: 0.75rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.host-copy,
.host-note,
.host-selected p,
.host-row small,
.host-chain-card small {
  margin: 0;
  color: var(--hdw-muted);
  font-size: 0.85rem;
  line-height: 1.5;
}

.host-state {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin: 0;
}

.host-state div {
  border: 1px solid var(--hdw-border);
  border-radius: 10px;
  background: var(--hdw-surface);
  padding: 10px;
}

.host-state dt,
.host-section-title span,
.host-field,
.host-checkbox {
  color: var(--hdw-muted);
  font-size: 0.76rem;
  font-weight: 700;
}

.host-state dd {
  margin: 3px 0 0;
  color: var(--hdw-ink);
  font-weight: 750;
}

.host-selected,
.host-section,
.host-form {
  display: grid;
  gap: 12px;
  border-top: 1px solid var(--hdw-border);
  padding-top: 14px;
}

.host-selected strong,
.host-selected span,
.host-row strong,
.host-chain-card strong {
  display: block;
}

.host-selected code,
.host-discovery-row code,
.host-result,
.host-chain-card small {
  font-family: var(--hdw-mono);
}

.host-selected code {
  display: block;
  overflow-wrap: anywhere;
  color: var(--hdw-muted);
  font-size: 0.82rem;
}

.host-chain-card,
.host-row {
  display: grid;
  gap: 12px;
  align-items: center;
  border: 1px solid var(--hdw-border);
  border-radius: 12px;
  background: var(--hdw-surface);
  padding: 12px;
}

.host-chain-card {
  grid-template-columns: minmax(0, 1fr) auto;
}

.host-row {
  grid-template-columns: minmax(0, 1fr) auto auto auto;
}

.host-row.is-selected,
.host-chain-card {
  border-color: oklch(0.78 0.05 150);
  background: var(--hdw-primary-tint);
}

.host-token-main {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  min-width: 0;
}

.host-token-logo {
  width: 32px;
  height: 32px;
  flex: 0 0 auto;
  border: 1px solid var(--hdw-border);
  border-radius: 999px;
  background: var(--hdw-bg);
  object-fit: cover;
}

.host-token-logo-fallback {
  display: inline-grid;
  place-items: center;
  background: var(--hdw-surface-strong);
  color: var(--hdw-muted);
  font-size: 0.68rem;
  font-weight: 850;
}

.host-list,
.host-form-grid,
.host-transfer-grid,
.host-activity-list,
.host-activity-filters {
  display: grid;
  gap: 8px;
}

.host-form-grid,
.host-transfer-grid,
.host-activity-filters {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.host-field-wide {
  grid-column: 1 / -1;
}

.host-badge {
  justify-self: start;
  border: 1px solid oklch(0.74 0.05 150);
  border-radius: 999px;
  background: oklch(0.96 0.025 150);
  color: oklch(0.31 0.08 150);
  font-size: 0.72rem;
  font-weight: 800;
  padding: 4px 8px;
  white-space: nowrap;
}

.host-badge-stack {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: flex-end;
}

.host-badge.is-muted {
  border-color: var(--hdw-border);
  background: var(--hdw-bg);
  color: var(--hdw-muted);
}

.host-badge.is-danger {
  border-color: oklch(0.82 0.08 30);
  background: oklch(0.97 0.025 30);
  color: oklch(0.36 0.12 30);
}

.host-inline-error {
  color: var(--hdw-danger);
  font-size: 0.8rem;
}

.host-button,
.host-link-button {
  min-height: 38px;
  border: 1px solid var(--hdw-border);
  border-radius: 10px;
  background: var(--hdw-bg);
  color: var(--hdw-ink);
  cursor: pointer;
  font: inherit;
  font-size: 0.86rem;
  font-weight: 750;
  padding: 8px 12px;
}

.host-link-button {
  min-height: auto;
  border: 0;
  color: var(--hdw-primary);
  padding: 0;
}

.host-button:hover:not(:disabled),
.host-link-button:hover:not(:disabled) {
  background: var(--hdw-surface);
}

.host-button:disabled,
.host-link-button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.host-button-primary {
  border-color: var(--hdw-primary);
  background: var(--hdw-primary);
  color: var(--hdw-on-primary);
}

.host-field,
.host-checkbox {
  display: grid;
  gap: 7px;
}

.host-checkbox {
  align-content: end;
  grid-template-columns: auto 1fr;
  align-items: center;
  padding-bottom: 10px;
}

.host-field input,
.host-field textarea,
.host-field select {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--hdw-border);
  border-radius: 10px;
  background: var(--hdw-bg);
  color: var(--hdw-ink);
  font: inherit;
  font-size: 0.9rem;
  line-height: 1.45;
  padding: 10px 12px;
}

.host-field input:disabled {
  background: var(--hdw-surface-strong);
  color: var(--hdw-muted);
}

.host-field select:disabled {
  background: var(--hdw-surface-strong);
  color: var(--hdw-muted);
}

.host-field textarea {
  resize: vertical;
}

.host-field input:focus,
.host-field textarea:focus,
.host-field select:focus,
.host-button:focus-visible,
.host-link-button:focus-visible {
  outline: none;
  box-shadow: var(--hdw-focus);
}

.host-actions,
.host-row-actions {
  flex-wrap: wrap;
}

.host-row-actions {
  justify-content: flex-end;
}

.host-discovery-form {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.host-discovery-list {
  display: grid;
  gap: 7px;
  max-height: 190px;
  overflow: auto;
}

.host-discovery-row {
  display: grid;
  grid-template-columns: 42px 1fr auto auto;
  gap: 8px;
  align-items: center;
  border: 1px solid var(--hdw-border);
  border-radius: 10px;
  background: var(--hdw-surface);
  color: var(--hdw-muted);
  font-size: 0.8rem;
  padding: 8px 10px;
}

.host-discovery-row.is-used {
  border-color: var(--hdw-primary);
  background: var(--hdw-primary-tint);
  color: var(--hdw-ink);
}

.host-activity-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 12px;
  align-items: flex-start;
  border: 1px solid var(--hdw-border);
  border-radius: 12px;
  background: var(--hdw-surface);
  padding: 12px;
}

.host-activity-main {
  display: grid;
  gap: 4px;
}

.host-activity-main small,
.host-activity-main a {
  color: var(--hdw-muted);
  font-size: 0.82rem;
  line-height: 1.45;
}

.host-activity-main a {
  color: var(--hdw-primary);
  font-weight: 800;
  text-decoration: none;
}

.host-activity-main .host-activity-error {
  color: var(--hdw-danger);
}

.host-activity-main a:hover {
  text-decoration: underline;
}

.host-success,
.host-error {
  margin: 0;
  border-radius: 10px;
  font-size: 0.88rem;
  padding: 10px 12px;
}

.host-success {
  border: 1px solid oklch(0.82 0.05 150);
  background: oklch(0.96 0.025 150);
  color: oklch(0.31 0.08 150);
}

.host-explorer-link {
  margin: 0;
}

.host-explorer-link a {
  color: var(--hdw-primary);
  font-size: 0.86rem;
  font-weight: 800;
  text-decoration: none;
}

.host-explorer-link a:hover {
  text-decoration: underline;
}

.host-error {
  border: 1px solid oklch(0.82 0.08 30);
  background: oklch(0.97 0.025 30);
  color: oklch(0.36 0.12 30);
}

.host-result {
  max-height: 260px;
  overflow: auto;
  margin: 0;
  border: 1px solid var(--hdw-border);
  border-radius: 12px;
  background: oklch(0.18 0.012 150);
  color: oklch(0.96 0.012 150);
  font-size: 0.78rem;
  line-height: 1.5;
  padding: 12px;
  white-space: pre-wrap;
}

@media (max-width: 720px) {
  .host-panel {
    padding: 18px;
  }

  .host-header,
  .host-section-title,
  .host-actions,
  .host-row-actions,
  .host-form-head {
    flex-direction: column;
  }

  .host-state,
  .host-discovery-form,
  .host-discovery-row,
  .host-chain-card,
  .host-row,
  .host-form-grid,
  .host-transfer-grid,
  .host-activity-row,
  .host-activity-filters {
    grid-template-columns: 1fr;
  }

  .host-field-wide {
    grid-column: auto;
  }
}
</style>
