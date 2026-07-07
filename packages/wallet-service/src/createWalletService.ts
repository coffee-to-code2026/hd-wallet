import {
  RESET_DEVICE_CONFIRMATION,
  WalletError,
  normalizeWalletError,
  type ApprovalRequest,
  type HdDiscoveryCandidate,
  type WalletAgentSigner,
  type WalletActivityApi,
  type WalletActivityRecord,
  type WalletErrorCode,
  type WalletChainApi,
  type WalletChainClient,
  type WalletChainClientFactory,
  type WalletChainConfig,
  type WalletChainInfo,
  type WalletApprovalRequester,
  type WalletHardwareSigner,
  type KdfParams,
  type PublicAccount,
  type WalletAccountApi,
  type WalletAuthApi,
  type WalletProviderApi,
  type WalletProviderEventListener,
  type WalletProviderEventName,
  type WalletProviderRequest,
  type WalletSecureUnlockAdapter,
  type WalletSignApi,
  type WalletService,
  type WalletServiceEvent,
  type WalletServiceEventListener,
  type WalletServiceEventName,
  type WalletServiceEventsApi,
  type WalletTokenApi,
  type WalletTokenClient,
  type WalletTransactionRiskAnalyzer,
  type WalletTransactionRisk,
  type WalletTransactionSimulator,
  type WalletPolicyEngine,
  type WalletPolicyDecision,
  type WalletPolicyAction,
  type WalletRequestContext,
  type Erc20Token
} from '@hd-wallet/shared';
import type { Hex, SignableMessage, TransactionSerializable } from 'viem';
import { createWebCryptoWalletCryptoAdapter, MemoryStorageAdapter, WalletVault, type VaultStorageAdapter, type WalletCryptoAdapter } from '@hd-wallet/wallet-core';
import { AutoLockController } from './autoLock';
import { LoginGuard } from './loginGuard';

export type CreateWalletServiceOptions = {
  storage?: VaultStorageAdapter;
  crypto?: WalletCryptoAdapter;
  kdfParams?: KdfParams;
  autoLockMinutes?: number;
  chainClient?: WalletChainClient;
  chainClientFactory?: WalletChainClientFactory;
  chainClients?: WalletChainConfig[];
  defaultChainId?: number;
  tokenClient?: WalletTokenClient;
  hardwareSigner?: WalletHardwareSigner;
  agentSigner?: WalletAgentSigner;
  transactionRiskAnalyzer?: WalletTransactionRiskAnalyzer;
  transactionSimulator?: WalletTransactionSimulator;
  policyEngine?: WalletPolicyEngine;
  secureUnlockAdapter?: WalletSecureUnlockAdapter;
  approvalRequester?: WalletApprovalRequester;
  approvalTimeoutMs?: number;
  now?: () => number;
  createId?: () => string;
  createApprovalId?: () => string;
  createActivityId?: () => string;
  loginGuard?: LoginGuard;
};

export function createWalletService(options: CreateWalletServiceOptions = {}): WalletService {
  const storage = options.storage ?? new MemoryStorageAdapter();
  const now = options.now ?? (() => Date.now());
  const vault = new WalletVault({
    storage,
    crypto: options.crypto ?? createWebCryptoWalletCryptoAdapter(),
    kdfParams: options.kdfParams,
    now,
    createId: options.createId
  });
  const loginGuard = options.loginGuard ?? new LoginGuard({ now: options.now });
  const approvalTimeoutMs = options.approvalTimeoutMs ?? 60_000;
  const createApprovalId = options.createApprovalId ?? (() => `approval-${now()}-${Math.random().toString(36).slice(2, 10)}`);
  const createActivityId = options.createActivityId ?? (() => `activity-${now()}-${Math.random().toString(36).slice(2, 10)}`);
  const serviceListeners = new Set<WalletServiceEventListener>();
  const namedServiceListeners = new Map<WalletServiceEventName, Set<WalletServiceEventListener>>();
  const providerListeners = new Map<WalletProviderEventName, Set<WalletProviderEventListener>>();
  const chainRegistry = new Map<number, WalletChainConfig>();
  const singleChainClientId = options.chainClient?.chainId ?? options.defaultChainId;
  if (options.chainClient && singleChainClientId) {
    chainRegistry.set(singleChainClientId, {
      chainId: singleChainClientId,
      client: {
        ...options.chainClient,
        chainId: options.chainClient.chainId ?? singleChainClientId
      }
    });
  }
  for (const chain of options.chainClients ?? []) {
    chainRegistry.set(chain.chainId, {
      ...chain,
      client: {
        ...chain.client,
        chainId: chain.client.chainId ?? chain.chainId
      }
    });
  }
  let selectedChainId = options.defaultChainId
    ?? singleChainClientId
    ?? options.chainClients?.[0]?.chainId
    ?? null;

  const autoLock = new AutoLockController({
    minutes: options.autoLockMinutes ?? 15,
    onLock: () => {
      vault.lock();
      autoLock.clear();
      emitLockedState();
    }
  });

  function touchIfUnlocked(): void {
    if (vault.isUnlocked()) autoLock.touch();
  }

  async function call<T>(fn: () => Promise<T> | T): Promise<T> {
    try {
      const value = await fn();
      touchIfUnlocked();
      return value;
    } catch (error) {
      throw normalizeWalletError(error);
    }
  }

  function notifyServiceListener(listener: WalletServiceEventListener, event: WalletServiceEvent): void {
    try {
      listener(event);
    } catch {
      // Host listener errors must not break committed wallet state transitions.
    }
  }

  function emitServiceEvent<Name extends WalletServiceEventName>(event: WalletServiceEvent<Name>): void {
    const typedEvent = event as WalletServiceEvent;
    const namedListeners = namedServiceListeners.get(event.type);
    if (namedListeners) {
      for (const listener of namedListeners) notifyServiceListener(listener, typedEvent);
    }
    for (const listener of serviceListeners) notifyServiceListener(listener, typedEvent);
  }

  function emitProviderEvent(event: WalletProviderEventName, payload: unknown): void {
    const listeners = providerListeners.get(event);
    if (!listeners) return;
    for (const listener of listeners) {
      try {
        listener(payload);
      } catch {
        // Host dApp listeners must not break wallet state transitions.
      }
    }
  }

  const events: WalletServiceEventsApi = {
    on(type, listener) {
      const existing = namedServiceListeners.get(type) ?? new Set<WalletServiceEventListener>();
      existing.add(listener as WalletServiceEventListener);
      namedServiceListeners.set(type, existing);
      return () => {
        existing.delete(listener as WalletServiceEventListener);
        if (existing.size === 0) namedServiceListeners.delete(type);
      };
    },
    subscribe(listener) {
      serviceListeners.add(listener);
      return () => {
        serviceListeners.delete(listener);
      };
    }
  };

  async function publicAccountState(): Promise<{ accounts: PublicAccount[]; selected: PublicAccount | null }> {
    if (!vault.isUnlocked()) {
      return { accounts: [], selected: null };
    }
    return {
      accounts: await vault.listAccounts(),
      selected: vault.selectedAccount()
    };
  }

  async function emitUnlockedState(): Promise<void> {
    const state = await publicAccountState();
    emitServiceEvent({
      type: 'unlocked',
      at: now(),
      ...state,
      backedUp: vault.isBackedUp()
    });
  }

  function emitLockedState(): void {
    const at = now();
    emitServiceEvent({ type: 'locked', at });
    emitServiceEvent({ type: 'accountsChanged', at, accounts: [], selected: null });
    emitServiceEvent({ type: 'selectedAccountChanged', at, account: null });
    emitProviderEvent('accountsChanged', []);
  }

  function emitResetState(): void {
    const at = now();
    emitServiceEvent({ type: 'reset', at });
    emitServiceEvent({ type: 'locked', at });
    emitServiceEvent({ type: 'backupChanged', at, backedUp: false });
    emitServiceEvent({ type: 'accountsChanged', at, accounts: [], selected: null });
    emitServiceEvent({ type: 'selectedAccountChanged', at, account: null });
    emitProviderEvent('accountsChanged', []);
  }

  async function emitAccountsChanged(): Promise<void> {
    const state = await publicAccountState();
    const at = now();
    emitServiceEvent({ type: 'accountsChanged', at, ...state });
    emitServiceEvent({ type: 'selectedAccountChanged', at, account: state.selected });
    emitProviderEvent('accountsChanged', await providerAccounts());
  }

  function emitBackupChanged(backedUp: boolean): void {
    emitServiceEvent({ type: 'backupChanged', at: now(), backedUp });
  }

  async function emitActivityChanged(latest?: WalletActivityRecord): Promise<void> {
    if (!vault.isUnlocked()) return;
    emitServiceEvent({
      type: 'activityChanged',
      at: now(),
      records: await vault.listActivity(),
      ...(latest ? { latest } : {})
    });
  }

  type ActivityDraft = Omit<WalletActivityRecord, 'id' | 'createdAt'> & {
    id?: string;
    createdAt?: number;
  };

  async function recordActivity(input: ActivityDraft): Promise<WalletActivityRecord> {
    const record: WalletActivityRecord = {
      ...input,
      id: input.id ?? createActivityId(),
      createdAt: input.createdAt ?? now()
    };
    await vault.recordActivity(record);
    await emitActivityChanged(record);
    return record;
  }

  function activityErrorDetails(error: unknown): NonNullable<WalletActivityRecord['error']> {
    const candidate = error as { code?: unknown; message?: unknown };
    return {
      ...(typeof candidate?.code === 'string' ? { code: candidate.code as WalletErrorCode } : {}),
      message: typeof candidate?.message === 'string' && candidate.message
        ? candidate.message
        : 'Action failed'
    };
  }

  async function recordFailedActivity(input: Omit<ActivityDraft, 'status' | 'error'>, error: unknown): Promise<void> {
    try {
      await recordActivity({
        ...input,
        status: 'failed',
        error: activityErrorDetails(error)
      });
    } catch {
      // Failure indexing is best-effort and must not mask the original signing/transfer error.
    }
  }

  async function resolvePublicAccount(accountId?: string): Promise<PublicAccount> {
    if (accountId) {
      const account = (await vault.listAccounts({ includeHidden: true })).find((candidate) => candidate.id === accountId);
      if (!account) throw new WalletError('NO_SUCH_ACCOUNT', 'Account not found');
      return account;
    }
    const account = vault.selectedAccount();
    if (!account) throw new WalletError('NO_SELECTED_ACCOUNT', 'No selected account');
    return account;
  }

  async function resolveSigningAccount(accountId?: string): Promise<PublicAccount> {
    const account = await resolvePublicAccount(accountId);
    if (account.type === 'watch') throw new WalletError('NO_PRIVATE_KEY', 'Watch accounts cannot sign');
    return account;
  }

  function requireHardwareSigner(): WalletHardwareSigner {
    if (!options.hardwareSigner) {
      throw new WalletError('HARDWARE_SIGNER_NOT_CONFIGURED', 'Hardware signer is not configured');
    }
    return options.hardwareSigner;
  }

  function requireAgentSigner(): WalletAgentSigner {
    if (!options.agentSigner) {
      throw new WalletError('AGENT_SIGNER_NOT_CONFIGURED', 'Agent signer is not configured');
    }
    return options.agentSigner;
  }

  function requireSecureUnlockAdapter(): WalletSecureUnlockAdapter {
    if (!options.secureUnlockAdapter) {
      throw new WalletError('SECURE_UNLOCK_NOT_CONFIGURED', 'Secure unlock adapter is not configured');
    }
    return options.secureUnlockAdapter;
  }

  async function assertSecureUnlockAvailable(adapter: WalletSecureUnlockAdapter): Promise<void> {
    if (adapter.isAvailable && !await adapter.isAvailable()) {
      throw new WalletError('SECURE_UNLOCK_UNAVAILABLE', 'Secure unlock is not available');
    }
  }

  async function runFreshPasswordAction<T>(operation: () => Promise<T>): Promise<T> {
    loginGuard.assertNotLocked();
    try {
      const result = await operation();
      loginGuard.recordSuccess();
      return result;
    } catch (error) {
      if (error instanceof WalletError && error.code === 'BAD_PASSWORD') {
        loginGuard.recordFailure();
      }
      throw error;
    }
  }

  async function verifyFreshPassword(password: string, verify: (password: string) => Promise<void>): Promise<void> {
    await runFreshPasswordAction(() => verify(password));
  }

  async function syncSecureUnlockSecretAfterPasswordChange(newPassword: string): Promise<void> {
    const adapter = options.secureUnlockAdapter;
    if (!adapter) return;
    try {
      if (adapter.isAvailable && !await adapter.isAvailable()) return;
      const enabled = adapter.isEnabled ? await adapter.isEnabled() : true;
      if (!enabled) return;
      await adapter.storeSecret({ password: newPassword });
    } catch {
      try {
        await adapter.removeSecret();
      } catch {
        // Secure-unlock sync is best-effort after the vault password has already changed.
      }
    }
  }

  async function requestApproval(request: ApprovalRequest): Promise<void> {
    if (!options.approvalRequester) return;
    const result = await options.approvalRequester.request(request);
    if (result.approved) return;
    if (result.reason === 'timeout') throw new WalletError('APPROVAL_TIMEOUT', 'Approval timed out');
    throw new WalletError('USER_REJECTED', 'User rejected approval');
  }

  async function evaluatePolicy<transaction extends TransactionSerializable = TransactionSerializable>(input: {
    action: WalletPolicyAction;
    account: PublicAccount;
    chainId?: number;
    context?: WalletRequestContext;
    transaction?: transaction;
    token?: Erc20Token;
    amount?: bigint;
    risk?: WalletTransactionRisk;
  }): Promise<WalletPolicyDecision | undefined> {
    if (!options.policyEngine) return undefined;
    const decision = await options.policyEngine(input);
    if (!decision) return undefined;
    if (!decision.allowed || decision.level === 'deny') {
      throw new WalletError('POLICY_VIOLATION', decision.reason ?? 'Action blocked by wallet policy');
    }
    return decision;
  }

  async function analyzeTransactionWithAdapters<transaction extends TransactionSerializable = TransactionSerializable>(input: {
    account: PublicAccount;
    transaction: transaction;
    context?: WalletRequestContext;
  }): Promise<WalletTransactionRisk> {
    const localRisk = analyzeTransactionRisk(input.transaction);
    const chainId = transactionChainId(input.transaction);
    const simulation = options.transactionSimulator
      ? await options.transactionSimulator({
          account: input.account,
          transaction: input.transaction,
          chainId,
          localRisk,
          context: input.context
        })
      : undefined;

    const riskInput = simulation
      ? {
          ...localRisk,
          simulation,
          warnings: [...localRisk.warnings, ...(simulation.warnings ?? [])]
        }
      : localRisk;

    return options.transactionRiskAnalyzer
      ? await options.transactionRiskAnalyzer({
          account: input.account,
          transaction: input.transaction,
          chainId,
          localRisk: riskInput,
          simulation,
          context: input.context
        })
      : riskInput;
  }

  function chainInfo(config: WalletChainConfig): WalletChainInfo {
    const { client: _client, ...info } = config;
    return info;
  }

  function listChainInfos(): WalletChainInfo[] {
    return Array.from(chainRegistry.values()).map(chainInfo);
  }

  function selectedChainInfo(): WalletChainInfo | null {
    if (selectedChainId === null) return null;
    const config = chainRegistry.get(selectedChainId);
    return config ? chainInfo(config) : null;
  }

  function requireChainClient(chainId?: number): WalletChainClient {
    const targetChainId = chainId ?? selectedChainId;
    if (targetChainId !== null && targetChainId !== undefined) {
      const config = chainRegistry.get(targetChainId);
      if (config) return config.client;
      if (options.chainClient && options.chainClient.chainId === targetChainId) return options.chainClient;
      throw new WalletError('CHAIN_CLIENT_NOT_CONFIGURED', 'Chain client is not configured');
    }
    if (options.chainClient) return options.chainClient;
    throw new WalletError('CHAIN_CLIENT_NOT_CONFIGURED', 'Chain client is not configured');
  }

  function selectChainOrThrow(chainId: number): WalletChainInfo {
    const config = chainRegistry.get(chainId);
    if (!config) throw new WalletError('CHAIN_CLIENT_NOT_CONFIGURED', `Chain ${chainId} is not configured`);
    selectedChainId = chainId;
    const info = chainInfo(config);
    emitServiceEvent({ type: 'chainChanged', at: now(), chain: info });
    emitProviderEvent('chainChanged', hexQuantity(chainId));
    return info;
  }

  function addChainConfig(config: WalletChainConfig): WalletChainInfo {
    chainRegistry.set(config.chainId, {
      ...config,
      client: {
        ...config.client,
        chainId: config.client.chainId ?? config.chainId
      }
    });
    if (selectedChainId === null) selectedChainId = config.chainId;
    return chainInfo(chainRegistry.get(config.chainId)!);
  }

  function removeChainConfig(chainId: number): { ok: true; selected: WalletChainInfo | null } {
    if (!chainRegistry.has(chainId)) {
      throw new WalletError('CHAIN_CLIENT_NOT_CONFIGURED', `Chain ${chainId} is not configured`);
    }

    const wasSelected = selectedChainId === chainId;
    chainRegistry.delete(chainId);

    if (wasSelected) {
      const fallback = chainRegistry.keys().next();
      selectedChainId = fallback.done ? null : fallback.value;
      const selected = selectedChainInfo();
      emitServiceEvent({ type: 'chainChanged', at: now(), chain: selected });
      if (selected) emitProviderEvent('chainChanged', hexQuantity(selected.chainId));
      return { ok: true, selected };
    }

    return { ok: true, selected: selectedChainInfo() };
  }

  function requireTokenClient(): WalletTokenClient {
    if (!options.tokenClient) {
      throw new WalletError('TOKEN_CLIENT_NOT_CONFIGURED', 'Token client is not configured');
    }
    return options.tokenClient;
  }

  function assertEvmAddress(address: `0x${string}`): void {
    if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
      throw new WalletError('BAD_ADDRESS', 'Invalid EVM address');
    }
  }

  function encodeErc20Transfer(to: `0x${string}`, amount: bigint): `0x${string}` {
    assertEvmAddress(to);
    if (amount <= 0n) throw new WalletError('BAD_ADDRESS', 'Token transfer amount must be greater than 0');
    const selector = 'a9059cbb';
    const encodedTo = to.slice(2).toLowerCase().padStart(64, '0');
    const encodedAmount = amount.toString(16).padStart(64, '0');
    return `0x${selector}${encodedTo}${encodedAmount}` as `0x${string}`;
  }

  function transactionField(transaction: TransactionSerializable, field: 'to' | 'data' | 'value'): unknown {
    return (transaction as Record<string, unknown>)[field];
  }

  function transactionChainId(transaction: TransactionSerializable): number | undefined {
    const value = (transaction as Record<string, unknown>).chainId;
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value;
    if (typeof value === 'bigint' && value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= 0n) return Number(value);
    return undefined;
  }

  function transactionActivityDetails(transaction: TransactionSerializable): WalletActivityRecord['transaction'] {
    const to = transactionField(transaction, 'to');
    const value = transactionField(transaction, 'value');
    const data = transactionField(transaction, 'data');
    const nonce = (transaction as Record<string, unknown>).nonce;
    const details: NonNullable<WalletActivityRecord['transaction']> = {};
    if (typeof to === 'string' && /^0x[a-fA-F0-9]{40}$/.test(to)) details.to = to as `0x${string}`;
    if (typeof value === 'bigint') details.value = value.toString();
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) details.value = String(value);
    if (isHex(data) && data.length >= 10) details.dataSelector = data.slice(0, 10) as `0x${string}`;
    if (typeof nonce === 'number' && Number.isSafeInteger(nonce) && nonce >= 0) details.nonce = nonce;
    return Object.keys(details).length ? details : undefined;
  }

  function decodeAddressWord(data: string, wordIndex: number): `0x${string}` | undefined {
    const start = 10 + wordIndex * 64;
    const word = data.slice(start, start + 64);
    if (word.length !== 64) return undefined;
    const address = `0x${word.slice(24)}` as `0x${string}`;
    return /^0x[a-fA-F0-9]{40}$/.test(address) ? address : undefined;
  }

  function decodeUintWord(data: string, wordIndex: number): bigint | undefined {
    const start = 10 + wordIndex * 64;
    const word = data.slice(start, start + 64);
    if (word.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(word)) return undefined;
    return BigInt(`0x${word}`);
  }

  function decodeBoolWord(data: string, wordIndex: number): boolean | undefined {
    const value = decodeUintWord(data, wordIndex);
    if (value === undefined) return undefined;
    return value !== 0n;
  }

  function stringAmount(value: bigint | undefined): string | undefined {
    return value === undefined ? undefined : value.toString();
  }

  function analyzeTransactionRisk(transaction: TransactionSerializable): WalletTransactionRisk {
    const to = transactionField(transaction, 'to');
    const value = transactionField(transaction, 'value');
    const data = transactionField(transaction, 'data');
    const contract = typeof to === 'string' && /^0x[a-fA-F0-9]{40}$/.test(to) ? to as `0x${string}` : undefined;
    const nativeValue = typeof value === 'bigint' ? value : 0n;
    const hexData = isHex(data) ? data.toLowerCase() as `0x${string}` : undefined;

    if (!hexData || hexData === '0x') {
      if (nativeValue > 0n) {
        return {
          level: 'medium',
          kind: 'nativeTransfer',
          summary: 'Native token transfer',
          recipient: contract,
          amount: nativeValue.toString(),
          warnings: ['This transfers native chain value from the selected account.']
        };
      }
      return {
        level: 'low',
        kind: 'contractCall',
        summary: 'Empty-data transaction',
        contract,
        warnings: []
      };
    }

    const selector = hexData.slice(0, 10) as `0x${string}`;
    if (selector === '0xa9059cbb') {
      const recipient = decodeAddressWord(hexData, 0);
      const amount = decodeUintWord(hexData, 1);
      return {
        level: 'medium',
        kind: 'erc20Transfer',
        summary: 'ERC20 transfer',
        contract,
        recipient,
        amount: stringAmount(amount),
        selector,
        warnings: ['This transfers ERC20 tokens from the selected account.']
      };
    }

    if (selector === '0x095ea7b3') {
      const spender = decodeAddressWord(hexData, 0);
      const amount = decodeUintWord(hexData, 1);
      const unlimited = amount === (1n << 256n) - 1n;
      return {
        level: unlimited ? 'high' : 'medium',
        kind: 'erc20Approve',
        summary: unlimited ? 'Unlimited ERC20 approval' : 'ERC20 approval',
        contract,
        spender,
        amount: stringAmount(amount),
        unlimited,
        selector,
        warnings: [
          unlimited
            ? 'This grants unlimited token spending permission to another address.'
            : 'This grants token spending permission to another address.'
        ]
      };
    }

    if (selector === '0x23b872dd' || selector === '0x42842e0e' || selector === '0xb88d4fde') {
      const recipient = decodeAddressWord(hexData, 1);
      const tokenId = decodeUintWord(hexData, 2);
      return {
        level: 'medium',
        kind: selector === '0x23b872dd' ? 'erc721Transfer' : 'erc721Transfer',
        summary: 'NFT transfer',
        contract,
        recipient,
        tokenId: stringAmount(tokenId),
        selector,
        warnings: ['This transfers an NFT. Verify the recipient and token id before approving.']
      };
    }

    if (selector === '0x081812fc') {
      const recipient = decodeAddressWord(hexData, 0);
      const tokenId = decodeUintWord(hexData, 1);
      return {
        level: 'high',
        kind: 'erc721Approve',
        summary: 'NFT approval',
        contract,
        recipient,
        tokenId: stringAmount(tokenId),
        selector,
        warnings: ['This grants permission to transfer a specific NFT.']
      };
    }

    if (selector === '0xa22cb465') {
      const operator = decodeAddressWord(hexData, 0);
      const approved = decodeBoolWord(hexData, 1);
      return {
        level: approved ? 'high' : 'medium',
        kind: 'erc721SetApprovalForAll',
        summary: approved ? 'NFT approval for all' : 'NFT approval revocation',
        contract,
        operator,
        selector,
        warnings: [
          approved
            ? 'This grants an operator permission to transfer all NFTs in this collection.'
            : 'This revokes an operator permission.'
        ]
      };
    }

    if (selector === '0xf242432a') {
      const recipient = decodeAddressWord(hexData, 1);
      const tokenId = decodeUintWord(hexData, 2);
      const amount = decodeUintWord(hexData, 3);
      return {
        level: 'medium',
        kind: 'erc1155Transfer',
        summary: 'ERC1155 transfer',
        contract,
        recipient,
        tokenId: stringAmount(tokenId),
        amount: stringAmount(amount),
        selector,
        warnings: ['This transfers ERC1155 tokens. Verify the recipient, token id, and amount.']
      };
    }

    if (selector === '0x2eb2c2d6') {
      const recipient = decodeAddressWord(hexData, 1);
      return {
        level: 'medium',
        kind: 'erc1155BatchTransfer',
        summary: 'ERC1155 batch transfer',
        contract,
        recipient,
        selector,
        warnings: ['This transfers multiple ERC1155 token ids and amounts.']
      };
    }

    return {
      level: 'unknown',
      kind: 'unknown',
      summary: 'Unknown contract call',
      contract,
      selector,
      warnings: ['This contract call is not recognized by the built-in risk analyzer.']
    };
  }

  function assertParamsArray(params: unknown[] | Record<string, unknown> | undefined, method: string): unknown[] {
    if (params === undefined) return [];
    if (!Array.isArray(params)) throw new WalletError('BAD_REQUEST', `${method} expects array params`);
    return params;
  }

  function isHex(value: unknown): value is `0x${string}` {
    return typeof value === 'string' && /^0x[0-9a-fA-F]*$/.test(value);
  }

  function bigintFromQuantity(value: unknown, field: string, fallback = 0n): bigint {
    if (value === undefined || value === null || value === '') return fallback;
    if (typeof value === 'bigint') return value;
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
    if (isHex(value)) return BigInt(value);
    if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
    throw new WalletError('BAD_REQUEST', `Invalid ${field}`);
  }

  function numberFromQuantity(value: unknown, field: string): number | undefined {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = bigintFromQuantity(value, field);
    if (parsed > BigInt(Number.MAX_SAFE_INTEGER)) throw new WalletError('BAD_REQUEST', `${field} is too large`);
    return Number(parsed);
  }

  function hexQuantity(value: bigint | number): Hex {
    return `0x${BigInt(value).toString(16)}` as Hex;
  }

  async function addEthereumChainFromProviderRequest(request: unknown): Promise<WalletChainInfo> {
    if (!request || typeof request !== 'object') throw new WalletError('BAD_REQUEST', 'wallet_addEthereumChain requires a chain request');
    const chainRequest = request as Record<string, unknown>;
    const chainId = numberFromQuantity(chainRequest.chainId, 'chainId');
    if (chainId === undefined) throw new WalletError('BAD_REQUEST', 'wallet_addEthereumChain requires chainId');
    const rpcUrls = Array.isArray(chainRequest.rpcUrls) ? chainRequest.rpcUrls.filter((url): url is string => typeof url === 'string' && url.length > 0) : [];
    if (!rpcUrls.length) throw new WalletError('BAD_REQUEST', 'wallet_addEthereumChain requires at least one rpcUrl');
    if (chainRegistry.has(chainId)) return chainInfo(chainRegistry.get(chainId)!);
    if (!options.chainClientFactory) {
      throw new WalletError('CHAIN_SWITCH_UNSUPPORTED', 'Adding chains at runtime requires chainClientFactory');
    }
    const nativeCurrencyInput = chainRequest.nativeCurrency;
    const nativeCurrency = nativeCurrencyInput && typeof nativeCurrencyInput === 'object'
      ? nativeCurrencyInput as Record<string, unknown>
      : null;
    const info: WalletChainInfo = {
      chainId,
      ...(typeof chainRequest.chainName === 'string' ? { name: chainRequest.chainName } : {}),
      ...(nativeCurrency
        && typeof nativeCurrency.name === 'string'
        && typeof nativeCurrency.symbol === 'string'
        && typeof nativeCurrency.decimals === 'number'
        ? {
            nativeCurrency: {
              name: nativeCurrency.name,
              symbol: nativeCurrency.symbol,
              decimals: nativeCurrency.decimals
            }
          }
        : {}),
      rpcUrl: rpcUrls[0]
    };
    const client = await options.chainClientFactory(info);
    return addChainConfig({ ...info, client });
  }

  async function providerAccounts(): Promise<`0x${string}`[]> {
    if (!vault.isUnlocked()) return [];
    return (await vault.listAccounts())
      .filter((account) => account.type !== 'watch')
      .map((account) => account.address);
  }

  async function resolveProviderSigningAccount(address?: string): Promise<PublicAccount> {
    const accounts = await vault.listAccounts({ includeHidden: true });
    const account = address
      ? accounts.find((candidate) => candidate.address.toLowerCase() === address.toLowerCase())
      : vault.selectedAccount();
    if (!account) throw new WalletError(address ? 'NO_SUCH_ACCOUNT' : 'NO_SELECTED_ACCOUNT', 'Account not found');
    if (account.type === 'watch') throw new WalletError('NO_PRIVATE_KEY', 'Watch accounts cannot sign');
    return account;
  }

  function providerMessage(value: unknown): SignableMessage {
    if (isHex(value)) return { raw: value };
    if (typeof value === 'string') return value;
    throw new WalletError('BAD_REQUEST', 'Message must be a string or hex data');
  }

  const readOnlyProviderMethods = new Set([
    'web3_clientVersion',
    'eth_blockNumber',
    'eth_call',
    'eth_feeHistory',
    'eth_gasPrice',
    'eth_getBlockByHash',
    'eth_getBlockByNumber',
    'eth_getBlockTransactionCountByHash',
    'eth_getBlockTransactionCountByNumber',
    'eth_getCode',
    'eth_getFilterChanges',
    'eth_getFilterLogs',
    'eth_getLogs',
    'eth_getProof',
    'eth_getStorageAt',
    'eth_getTransactionByBlockHashAndIndex',
    'eth_getTransactionByBlockNumberAndIndex',
    'eth_getTransactionByHash',
    'eth_getTransactionReceipt',
    'eth_hashrate',
    'eth_maxPriorityFeePerGas',
    'eth_mining',
    'eth_protocolVersion',
    'eth_syncing'
  ]);

  async function passthroughProviderRequest(method: string, params: unknown[] | Record<string, unknown>): Promise<unknown> {
    if (!readOnlyProviderMethods.has(method)) {
      throw new WalletError('UNSUPPORTED_METHOD', `Unsupported provider method: ${method}`);
    }
    const chainClient = requireChainClient();
    if (!chainClient.request) {
      throw new WalletError('UNSUPPORTED_METHOD', `Provider passthrough is not configured for: ${method}`);
    }
    return chainClient.request({ method, params });
  }

  const auth: WalletAuthApi = {
    isInitialized: () => vault.isInitialized(),
    isUnlocked: async () => vault.isUnlocked(),

    setup: (input) => call(async () => {
      const result = await vault.setup(input);
      loginGuard.recordSuccess();
      autoLock.arm();
      await emitUnlockedState();
      emitBackupChanged(false);
      await emitAccountsChanged();
      return result;
    }),

    setupFromMnemonic: (input) => call(async () => {
      const result = await vault.setupFromMnemonic(input);
      loginGuard.recordSuccess();
      autoLock.arm();
      await emitUnlockedState();
      emitBackupChanged(true);
      await emitAccountsChanged();
      return result;
    }),

    unlock: (input) => call(async () => {
      loginGuard.assertNotLocked();
      try {
        await vault.unlock(input.password);
      } catch (error) {
        if (error instanceof WalletError && error.code === 'BAD_PASSWORD') {
          loginGuard.recordFailure();
        }
        throw error;
      }
      loginGuard.recordSuccess();
      autoLock.arm();
      await emitUnlockedState();
      emitBackupChanged(vault.isBackedUp());
      await emitAccountsChanged();
      return { ok: true as const };
    }),

    unlockWithSecureUnlock: () => call(async () => {
      const adapter = requireSecureUnlockAdapter();
      await assertSecureUnlockAvailable(adapter);
      loginGuard.assertNotLocked();
      let password: string;
      try {
        password = await adapter.loadSecret();
      } catch (error) {
        throw new WalletError('SECURE_UNLOCK_UNAVAILABLE', 'Secure unlock secret is not available', { cause: error });
      }
      try {
        await vault.unlock(password);
      } catch (error) {
        if (error instanceof WalletError && error.code === 'BAD_PASSWORD') {
          loginGuard.recordFailure();
        }
        throw error;
      }
      loginGuard.recordSuccess();
      autoLock.arm();
      await emitUnlockedState();
      emitBackupChanged(vault.isBackedUp());
      await emitAccountsChanged();
      return { ok: true as const };
    }),

    lock: () => call(async () => {
      vault.lock();
      autoLock.clear();
      emitLockedState();
      return { ok: true as const };
    }),

    changePassword: (input) => call(async () => {
      await runFreshPasswordAction(() => vault.changePassword(input));
      await syncSecureUnlockSecretAfterPasswordChange(input.newPassword);
      return { ok: true as const };
    }),

    resetDevice: (input) => call(async () => {
      if (input.confirmation !== RESET_DEVICE_CONFIRMATION) {
        throw new WalletError('BAD_REQUEST', `Type ${RESET_DEVICE_CONFIRMATION} to erase the local vault`);
      }
      await verifyFreshPassword(input.password, (password) => vault.verifyStoredPassword(password));
      vault.lock();
      autoLock.clear();
      await options.secureUnlockAdapter?.removeSecret();
      await storage.remove();
      emitResetState();
      return { ok: true as const };
    }),

    isSecureUnlockEnabled: () => call(async () => {
      if (!options.secureUnlockAdapter) return false;
      if (options.secureUnlockAdapter.isAvailable && !await options.secureUnlockAdapter.isAvailable()) return false;
      return options.secureUnlockAdapter.isEnabled ? await options.secureUnlockAdapter.isEnabled() : true;
    }),

    enableSecureUnlock: (input) => call(async () => {
      const adapter = requireSecureUnlockAdapter();
      await assertSecureUnlockAvailable(adapter);
      await vault.verifyPassword(input.password);
      await adapter.storeSecret({ password: input.password });
      return { ok: true as const };
    }),

    disableSecureUnlock: () => call(async () => {
      const adapter = requireSecureUnlockAdapter();
      await adapter.removeSecret();
      return { ok: true as const };
    }),

    isBackedUp: async () => vault.isBackedUp(),

    peekMnemonicForBackup: (input) => call(async () => {
      await verifyFreshPassword(input.password, (password) => vault.verifyPassword(password));
      return vault.peekMnemonicForBackup();
    }),

    confirmBackup: () => call(async () => {
      await vault.confirmBackup();
      emitBackupChanged(true);
      return { ok: true as const };
    })
  };

  const accounts: WalletAccountApi = {
    listAccounts: (input) => call(() => vault.listAccounts(input)),
    selectedAccount: () => call(() => vault.selectedAccount()),
    selectAccount: (input) => call(async () => {
      const account = await vault.selectAccount(input);
      await emitAccountsChanged();
      return account;
    }),
    createHdAccount: (input) => call(async () => {
      const account = await vault.createHdAccount(input);
      await emitAccountsChanged();
      return account;
    }),
    discoverHdAccounts: (input) => call(async () => {
      const chainClient = requireChainClient(input?.chainId);
      const gapLimit = input?.gapLimit ?? 5;
      const maxScan = input?.maxScan ?? 20;
      const startIndex = input?.startIndex ?? vault.nextHdAddressIndex();
      const chainId = input?.chainId ?? chainClient.chainId ?? selectedChainId ?? undefined;

      if (!Number.isInteger(gapLimit) || gapLimit <= 0) {
        throw new WalletError('BAD_ADDRESS', 'gapLimit must be a positive integer');
      }
      if (!Number.isInteger(maxScan) || maxScan <= 0) {
        throw new WalletError('BAD_ADDRESS', 'maxScan must be a positive integer');
      }

      const previews = vault.previewHdAccounts({ startIndex, count: maxScan });
      const candidates: HdDiscoveryCandidate[] = [];
      let consecutiveUnused = 0;
      let stoppedBy: 'gapLimit' | 'maxScan' = 'maxScan';

      for (const preview of previews) {
        const [transactionCount, balance] = await Promise.all([
          chainClient.getTransactionCount({ address: preview.address }),
          chainClient.getBalance({ address: preview.address })
        ]);
        const used = transactionCount > 0 || balance > 0n;
        candidates.push({
          ...preview,
          balance,
          transactionCount,
          used
        });

        consecutiveUnused = used ? 0 : consecutiveUnused + 1;
        if (consecutiveUnused >= gapLimit) {
          stoppedBy = 'gapLimit';
          break;
        }
      }

      return {
        chainId,
        startIndex,
        scannedCount: candidates.length,
        gapLimit,
        maxScan,
        stoppedBy,
        candidates
      };
    }),
    recoverHdAccounts: (input) => call(async () => {
      const hdIndexes = Array.from(new Set(input.hdIndexes)).sort((a, b) => a - b);
      const recovered = await Promise.all(hdIndexes.map((hdIndex) => vault.createHdAccount({ hdIndex })));
      await emitAccountsChanged();
      return recovered;
    }),
    importPrivateKey: (input) => call(async () => {
      const account = await vault.importPrivateKey(input);
      await emitAccountsChanged();
      return account;
    }),
    addWatchAccount: (input) => call(async () => {
      const account = await vault.addWatchAccount(input);
      await emitAccountsChanged();
      return account;
    }),
    addHardwareAccount: (input) => call(async () => {
      const account = await vault.addHardwareAccount(input);
      await emitAccountsChanged();
      return account;
    }),
    addAgentAccount: (input) => call(async () => {
      const account = await vault.addAgentAccount(input);
      await emitAccountsChanged();
      return account;
    }),
    renameAccount: (input) => call(async () => {
      const account = await vault.renameAccount(input);
      await emitAccountsChanged();
      return account;
    }),
    hideAccount: (input) => call(async () => {
      const account = await vault.hideAccount(input);
      await emitAccountsChanged();
      return account;
    }),
    removeImportedAccount: (input) => call(async () => {
      await runFreshPasswordAction(() => vault.removeImportedAccount(input));
      await emitAccountsChanged();
      return { ok: true as const };
    }),
    removeWatchAccount: (input) => call(async () => {
      await vault.removeWatchAccount(input);
      await emitAccountsChanged();
      return { ok: true as const };
    }),
    removeHardwareAccount: (input) => call(async () => {
      await vault.removeHardwareAccount(input);
      await emitAccountsChanged();
      return { ok: true as const };
    }),
    removeAgentAccount: (input) => call(async () => {
      await vault.removeAgentAccount(input);
      await emitAccountsChanged();
      return { ok: true as const };
    }),
    exportPrivateKey: (input) => call(async () => ({ privateKey: await runFreshPasswordAction(() => vault.exportPrivateKey(input)) }))
  };

  const sign: WalletSignApi = {
    signMessage: (input) => call(async () => {
      const account = await resolveSigningAccount(input.accountId);
      try {
        const hardwareSigner = account.type === 'hardware' ? requireHardwareSigner() : null;
        const agentSigner = account.type === 'agent' ? requireAgentSigner() : null;
        const policy = await evaluatePolicy({
          action: 'signMessage',
          account,
          context: input.context
        });
        await requestApproval({
          id: createApprovalId(),
          kind: 'signMessage',
          account,
          ...(input.context ? { context: input.context } : {}),
          ...(policy ? { policy } : {}),
          createdAt: now(),
          expiresAt: now() + approvalTimeoutMs,
          payload: { message: input.message }
        });
        const signature = account.type === 'hardware'
          ? await hardwareSigner!.signMessage({ account, message: input.message })
          : account.type === 'agent'
            ? await agentSigner!.signMessage({ account, message: input.message })
          : await vault.signMessage(input);
        await recordActivity({
          kind: 'signMessage',
          status: 'signed',
          account,
          summary: 'Signed message'
        });
        return signature;
      } catch (error) {
        await recordFailedActivity({
          kind: 'signMessage',
          account,
          summary: 'Sign message failed'
        }, error);
        throw error;
      }
    }),
    signTypedData: (input) => call(async () => {
      const account = await resolveSigningAccount(input.accountId);
      try {
        const hardwareSigner = account.type === 'hardware' ? requireHardwareSigner() : null;
        const agentSigner = account.type === 'agent' ? requireAgentSigner() : null;
        const policy = await evaluatePolicy({
          action: 'signTypedData',
          account,
          chainId: (() => {
            const chainId = input.domain && typeof input.domain === 'object'
              ? (input.domain as Record<string, unknown>).chainId
              : undefined;
            return typeof chainId === 'number' ? chainId : undefined;
          })(),
          context: input.context
        });
        await requestApproval({
          id: createApprovalId(),
          kind: 'signTypedData',
          account,
          ...(input.context ? { context: input.context } : {}),
          ...(policy ? { policy } : {}),
          createdAt: now(),
          expiresAt: now() + approvalTimeoutMs,
          payload: {
            domain: input.domain as Record<string, unknown> | undefined,
            primaryType: String(input.primaryType),
            types: input.types as Record<string, unknown>,
            message: input.message as Record<string, unknown> | undefined
          }
        });
        const signature = account.type === 'hardware' || account.type === 'agent'
          ? await (async () => {
          const { accountId: _accountId, context: _context, ...typedDataInput } = input;
          const signer = account.type === 'hardware' ? hardwareSigner! : agentSigner!;
          return signer.signTypedData({
            account,
            ...(typedDataInput as Record<string, unknown>)
          } as never);
        })()
          : await vault.signTypedData(input as never);
        await recordActivity({
          kind: 'signTypedData',
          status: 'signed',
          account,
          summary: `Signed typed data: ${String(input.primaryType)}`
        });
        return signature;
      } catch (error) {
        await recordFailedActivity({
          kind: 'signTypedData',
          account,
          summary: `Sign typed data failed: ${String(input.primaryType)}`
        }, error);
        throw error;
      }
    }),
    signTransaction: (input) => call(async () => {
      const account = await resolveSigningAccount(input.accountId);
      let risk: WalletTransactionRisk | undefined;
      try {
        const hardwareSigner = account.type === 'hardware' ? requireHardwareSigner() : null;
        const agentSigner = account.type === 'agent' ? requireAgentSigner() : null;
        risk = await analyzeTransactionWithAdapters({
          account,
          transaction: input.transaction,
          context: input.context
        });
        const policy = await evaluatePolicy({
          action: 'signTransaction',
          account,
          chainId: transactionChainId(input.transaction),
          context: input.context,
          transaction: input.transaction,
          risk
        });
        if (policy) {
          risk = {
            ...risk,
            policy,
            warnings: [...risk.warnings, ...policy.warnings]
          };
        }
        await requestApproval({
          id: createApprovalId(),
          kind: 'signTransaction',
          account,
          ...(input.context ? { context: input.context } : {}),
          ...(policy ? { policy } : {}),
          createdAt: now(),
          expiresAt: now() + approvalTimeoutMs,
          payload: { transaction: input.transaction, risk }
        });
        const signature = account.type === 'hardware'
          ? await hardwareSigner!.signTransaction({ account, transaction: input.transaction })
          : account.type === 'agent'
            ? await agentSigner!.signTransaction({ account, transaction: input.transaction })
          : await vault.signTransaction(input);
        await recordActivity({
          kind: 'signTransaction',
          status: 'signed',
          account,
          chainId: transactionChainId(input.transaction),
          summary: risk.summary,
          risk,
          transaction: transactionActivityDetails(input.transaction)
        });
        return signature;
      } catch (error) {
        await recordFailedActivity({
          kind: 'signTransaction',
          account,
          chainId: transactionChainId(input.transaction),
          summary: risk ? `Sign transaction failed: ${risk.summary}` : 'Sign transaction failed',
          ...(risk ? { risk } : {}),
          transaction: transactionActivityDetails(input.transaction)
        }, error);
        throw error;
      }
    })
  };

  const chain: WalletChainApi = {
    listChains: async () => listChainInfos(),
    selectedChain: async () => selectedChainInfo(),
    addChain: (input) => call(async () => addChainConfig(input)),
    removeChain: (input) => call(async () => removeChainConfig(input.chainId)),
    selectChain: (input) => call(async () => selectChainOrThrow(input.chainId)),
    getBalance: (input) => call(async () => {
      const chainClient = requireChainClient(input?.chainId);
      const account = await resolvePublicAccount(input?.accountId);
      const balance = await chainClient.getBalance({ address: account.address });
      return { account, balance, chainId: input?.chainId ?? chainClient.chainId ?? selectedChainId ?? undefined };
    }),
    transferNative: (input) => call(async () => {
      const chainClient = requireChainClient(input.chainId);
      const account = await resolveSigningAccount(input.accountId);
      const chainId = input.chainId ?? chainClient.chainId ?? selectedChainId ?? undefined;
      if (!chainId) {
        throw new WalletError('CHAIN_CLIENT_NOT_CONFIGURED', 'chainId is required for native transfer');
      }
      await evaluatePolicy({
        action: 'transferNative',
        account,
        chainId,
        context: input.context,
        amount: input.value
      });

      let nonce: number | undefined;
      try {
        nonce = input.nonce ?? await chainClient.getTransactionCount({ address: account.address });
        const gas = input.gas ?? await chainClient.estimateGas({
          account: account.address,
          to: input.to,
          value: input.value,
          data: input.data
        });

        const feeParams = (() => {
          if (input.gasPrice !== undefined) return { gasPrice: input.gasPrice } as const;
          if (input.maxFeePerGas !== undefined && input.maxPriorityFeePerGas !== undefined) {
            return {
              maxFeePerGas: input.maxFeePerGas,
              maxPriorityFeePerGas: input.maxPriorityFeePerGas
            } as const;
          }
          return null;
        })();

        const estimatedFees = feeParams ?? await chainClient.estimateFees();
        if (
          estimatedFees.gasPrice === undefined &&
          (estimatedFees.maxFeePerGas === undefined || estimatedFees.maxPriorityFeePerGas === undefined)
        ) {
          throw new WalletError('CHAIN_CLIENT_NOT_CONFIGURED', 'Chain client did not provide fee data');
        }

        const transaction =
          estimatedFees.gasPrice !== undefined
            ? {
                type: 'legacy' as const,
                chainId,
                nonce,
                gas,
                to: input.to,
                value: input.value,
                data: input.data,
                gasPrice: estimatedFees.gasPrice
              }
            : {
                type: 'eip1559' as const,
                chainId,
                nonce,
                gas,
                to: input.to,
                value: input.value,
                data: input.data,
                maxFeePerGas: estimatedFees.maxFeePerGas!,
                maxPriorityFeePerGas: estimatedFees.maxPriorityFeePerGas!
              };

        const serializedTransaction = await sign.signTransaction({
          accountId: input.accountId,
          transaction,
          context: input.context
        });

        const hash = await chainClient.sendRawTransaction({ serializedTransaction });
        await recordActivity({
          kind: 'transferNative',
          status: 'submitted',
          account,
          chainId,
          hash,
          summary: 'Submitted native transaction',
          transaction: {
            to: input.to,
            value: input.value.toString(),
            ...(input.data && input.data.length >= 10 ? { dataSelector: input.data.slice(0, 10) as `0x${string}` } : {}),
            nonce
          }
        });
        return { hash, serializedTransaction };
      } catch (error) {
        await recordFailedActivity({
          kind: 'transferNative',
          account,
          chainId,
          summary: 'Native transaction failed',
          transaction: {
            to: input.to,
            value: input.value.toString(),
            ...(input.data && input.data.length >= 10 ? { dataSelector: input.data.slice(0, 10) as `0x${string}` } : {}),
            ...(nonce !== undefined ? { nonce } : {})
          }
        }, error);
        throw error;
      }
    })
  };

  const tokens: WalletTokenApi = {
    getBalance: (input) => call(async () => {
      const tokenClient = requireTokenClient();
      const account = await resolvePublicAccount(input.accountId);
      const balance = await tokenClient.getBalance({ token: input.token, owner: account.address });
      return {
        account,
        token: input.token,
        balance
      };
    }),
    transfer: (input) => call(async () => {
      const account = await resolveSigningAccount(input.accountId);
      try {
        await evaluatePolicy({
          action: 'transferToken',
          account,
          chainId: input.chainId ?? input.token.chainId,
          context: input.context,
          token: input.token,
          amount: input.amount
        });
        const result = await chain.transferNative({
          accountId: input.accountId,
          to: input.token.address,
          value: 0n,
          data: encodeErc20Transfer(input.to, input.amount),
          chainId: input.chainId ?? input.token.chainId,
          context: input.context,
          nonce: input.nonce,
          gas: input.gas,
          gasPrice: input.gasPrice,
          maxFeePerGas: input.maxFeePerGas,
          maxPriorityFeePerGas: input.maxPriorityFeePerGas
        });
        await recordActivity({
          kind: 'transferToken',
          status: 'submitted',
          account,
          chainId: input.chainId ?? input.token.chainId,
          hash: result.hash,
          summary: `Submitted ${input.token.symbol} transfer`,
          token: input.token,
          amount: input.amount.toString(),
          transaction: {
            to: input.to,
            value: '0'
          }
        });
        return {
          ...result,
          token: input.token,
          amount: input.amount
        };
      } catch (error) {
        await recordFailedActivity({
          kind: 'transferToken',
          account,
          chainId: input.chainId ?? input.token.chainId,
          summary: `${input.token.symbol} transfer failed`,
          token: input.token,
          amount: input.amount.toString(),
          transaction: {
            to: input.to,
            value: '0'
          }
        }, error);
        throw error;
      }
    })
  };

  const activity: WalletActivityApi = {
    list: (input) => call(() => vault.listActivity(input)),
    clear: (input) => call(async () => {
      await vault.clearActivity(input);
      await emitActivityChanged();
      return { ok: true as const };
    })
  };

  const provider: WalletProviderApi = {
    request: <Result = unknown>(request: WalletProviderRequest) => call(async () => {
      const method = request.method;
      const params = assertParamsArray(request.params, method);
      const context = request.context;

      if (method === 'eth_accounts' || method === 'eth_requestAccounts') {
        return await providerAccounts();
      }

      if (method === 'eth_chainId') {
        const chainClient = requireChainClient();
        const chainId = chainClient.chainId ?? selectedChainId;
        if (!chainId) throw new WalletError('CHAIN_CLIENT_NOT_CONFIGURED', 'chainId is not configured');
        return hexQuantity(chainId);
      }

      if (method === 'net_version') {
        const chainClient = requireChainClient();
        const chainId = chainClient.chainId ?? selectedChainId;
        if (!chainId) throw new WalletError('CHAIN_CLIENT_NOT_CONFIGURED', 'chainId is not configured');
        return String(chainId);
      }

      if (method === 'wallet_switchEthereumChain') {
        const [request] = params;
        if (!request || typeof request !== 'object') throw new WalletError('BAD_REQUEST', 'wallet_switchEthereumChain requires a chain request');
        const chainId = numberFromQuantity((request as Record<string, unknown>).chainId, 'chainId');
        if (chainId === undefined) throw new WalletError('BAD_REQUEST', 'wallet_switchEthereumChain requires chainId');
        if (!chainRegistry.has(chainId)) throw new WalletError('CHAIN_SWITCH_UNSUPPORTED', `Chain ${chainId} is not configured`);
        selectChainOrThrow(chainId);
        return null;
      }

      if (method === 'wallet_addEthereumChain') {
        const [request] = params;
        await addEthereumChainFromProviderRequest(request);
        return null;
      }

      if (method === 'personal_sign') {
        const [first, second] = params;
        const address = typeof second === 'string' && /^0x[a-fA-F0-9]{40}$/.test(second)
          ? second
          : typeof first === 'string' && /^0x[a-fA-F0-9]{40}$/.test(first)
            ? first
            : undefined;
        const message = address === first ? second : first;
        const account = await resolveProviderSigningAccount(address);
        return await sign.signMessage({ accountId: account.id, message: providerMessage(message), context });
      }

      if (method === 'eth_signTypedData_v4' || method === 'eth_signTypedData') {
        const [addressParam, typedDataParam] = params;
        if (typeof addressParam !== 'string') throw new WalletError('BAD_REQUEST', `${method} requires an address`);
        const account = await resolveProviderSigningAccount(addressParam);
        let typedData: unknown;
        try {
          typedData = typeof typedDataParam === 'string' ? JSON.parse(typedDataParam) : typedDataParam;
        } catch (error) {
          throw new WalletError('BAD_REQUEST', 'Typed data must be valid JSON', { cause: error });
        }
        if (!typedData || typeof typedData !== 'object') throw new WalletError('BAD_REQUEST', `${method} requires typed data`);
        return await sign.signTypedData({ accountId: account.id, context, ...(typedData as Record<string, unknown>) } as never);
      }

      if (method === 'eth_getBalance') {
        const [address] = params;
        if (typeof address !== 'string') throw new WalletError('BAD_REQUEST', 'eth_getBalance requires an address');
        const balance = await requireChainClient().getBalance({ address: address as `0x${string}` });
        return hexQuantity(balance);
      }

      if (method === 'eth_getTransactionCount') {
        const [address] = params;
        if (typeof address !== 'string') throw new WalletError('BAD_REQUEST', 'eth_getTransactionCount requires an address');
        const nonce = await requireChainClient().getTransactionCount({ address: address as `0x${string}` });
        return hexQuantity(nonce);
      }

      if (method === 'eth_estimateGas') {
        const [tx] = params;
        if (!tx || typeof tx !== 'object') throw new WalletError('BAD_REQUEST', 'eth_estimateGas requires a transaction object');
        const transaction = tx as Record<string, unknown>;
        const from = typeof transaction.from === 'string' ? transaction.from as `0x${string}` : (await resolveProviderSigningAccount()).address;
        const to = transaction.to;
        if (typeof to !== 'string') throw new WalletError('BAD_REQUEST', 'eth_estimateGas requires a to address');
        assertEvmAddress(to as `0x${string}`);
        const data = transaction.data;
        if (data !== undefined && !isHex(data)) throw new WalletError('BAD_REQUEST', 'Invalid transaction data');
        const gas = await requireChainClient().estimateGas({
          account: from,
          to: to as `0x${string}`,
          value: bigintFromQuantity(transaction.value, 'value'),
          data: data as Hex | undefined
        });
        return hexQuantity(gas);
      }

      if (method === 'eth_sendRawTransaction') {
        const [serializedTransaction] = params;
        if (!isHex(serializedTransaction)) throw new WalletError('BAD_REQUEST', 'eth_sendRawTransaction requires hex data');
        return await requireChainClient().sendRawTransaction({ serializedTransaction });
      }

      if (method === 'eth_sendTransaction') {
        const [tx] = params;
        if (!tx || typeof tx !== 'object') throw new WalletError('BAD_REQUEST', 'eth_sendTransaction requires a transaction object');
        const transaction = tx as Record<string, unknown>;
        const account = await resolveProviderSigningAccount(typeof transaction.from === 'string' ? transaction.from : undefined);
        const requestedChainId = numberFromQuantity(transaction.chainId, 'chainId');
        const chainClient = requireChainClient(requestedChainId);
        const chainId = requestedChainId ?? chainClient.chainId ?? selectedChainId ?? undefined;
        if (!chainId) throw new WalletError('CHAIN_CLIENT_NOT_CONFIGURED', 'chainId is required for provider transaction');
        if (chainClient.chainId && chainClient.chainId !== chainId) {
          throw new WalletError('CHAIN_SWITCH_UNSUPPORTED', 'Transaction chainId does not match the configured chain');
        }

        const to = transaction.to;
        if (typeof to !== 'string') throw new WalletError('BAD_REQUEST', 'eth_sendTransaction requires a to address');
        assertEvmAddress(to as `0x${string}`);
        const data = transaction.data;
        if (data !== undefined && !isHex(data)) throw new WalletError('BAD_REQUEST', 'Invalid transaction data');
        const value = bigintFromQuantity(transaction.value, 'value');
        const nonce = numberFromQuantity(transaction.nonce, 'nonce') ?? await chainClient.getTransactionCount({ address: account.address });
        const gas = bigintFromQuantity(transaction.gas ?? transaction.gasLimit, 'gas', -1n);
        const resolvedGas = gas >= 0n
          ? gas
          : await chainClient.estimateGas({
              account: account.address,
              to: to as `0x${string}`,
              value,
              data: data as Hex | undefined
            });

        const gasPrice = transaction.gasPrice !== undefined ? bigintFromQuantity(transaction.gasPrice, 'gasPrice') : undefined;
        const maxFeePerGas = transaction.maxFeePerGas !== undefined ? bigintFromQuantity(transaction.maxFeePerGas, 'maxFeePerGas') : undefined;
        const maxPriorityFeePerGas = transaction.maxPriorityFeePerGas !== undefined
          ? bigintFromQuantity(transaction.maxPriorityFeePerGas, 'maxPriorityFeePerGas')
          : undefined;
        const feeParams = gasPrice !== undefined
          ? { gasPrice }
          : maxFeePerGas !== undefined && maxPriorityFeePerGas !== undefined
            ? { maxFeePerGas, maxPriorityFeePerGas }
            : await chainClient.estimateFees();
        if (
          feeParams.gasPrice === undefined &&
          (feeParams.maxFeePerGas === undefined || feeParams.maxPriorityFeePerGas === undefined)
        ) {
          throw new WalletError('CHAIN_CLIENT_NOT_CONFIGURED', 'Chain client did not provide fee data');
        }

        const signableTransaction = feeParams.gasPrice !== undefined
          ? {
              type: 'legacy' as const,
              chainId,
              nonce,
              gas: resolvedGas,
              to: to as `0x${string}`,
              value,
              data: data as Hex | undefined,
              gasPrice: feeParams.gasPrice
            }
          : {
              type: 'eip1559' as const,
              chainId,
              nonce,
              gas: resolvedGas,
              to: to as `0x${string}`,
              value,
              data: data as Hex | undefined,
              maxFeePerGas: feeParams.maxFeePerGas!,
              maxPriorityFeePerGas: feeParams.maxPriorityFeePerGas!
            };

        const serializedTransaction = await sign.signTransaction({
          accountId: account.id,
          transaction: signableTransaction as TransactionSerializable,
          context
        });
        const hash = await chainClient.sendRawTransaction({ serializedTransaction });
        await recordActivity({
          kind: 'sendTransaction',
          status: 'submitted',
          account,
          chainId,
          hash,
          summary: 'Submitted provider transaction',
          transaction: {
            to: to as `0x${string}`,
            value: value.toString(),
            ...(data && data.length >= 10 ? { dataSelector: data.slice(0, 10) as `0x${string}` } : {}),
            nonce
          }
        });
        return hash;
      }

      return await passthroughProviderRequest(method, params);
    }) as Promise<Result>,
    on(event, listener) {
      const listeners = providerListeners.get(event) ?? new Set<WalletProviderEventListener>();
      listeners.add(listener);
      providerListeners.set(event, listeners);
    },
    removeListener(event, listener) {
      const listeners = providerListeners.get(event);
      if (!listeners) return;
      listeners.delete(listener);
      if (listeners.size === 0) providerListeners.delete(event);
    }
  };

  return {
    auth,
    accounts,
    sign,
    chain,
    tokens,
    activity,
    provider,
    events,
    touch: () => touchIfUnlocked(),
    setAutoLockMinutes: (minutes: number) => autoLock.setMinutes(minutes)
  };
}
