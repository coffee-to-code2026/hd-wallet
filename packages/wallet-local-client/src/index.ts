import { WalletError, type ApprovalRequest, type Erc20Token, type HdDiscoveryResult, type WalletActivityListInput, type WalletActivityRecord, type WalletBalanceResult, type WalletChainInfo, type WalletErrorCode, type WalletProviderRequest, type WalletService, type WalletServiceEvent, type WalletServiceEventListener, type WalletServiceEventName, type WalletSignMessageInput, type WalletSignTransactionInput, type WalletSignTypedDataInput, type WalletTokenBalanceResult, type WalletTokenTransferResult } from '@hd-wallet/shared';
import type { SerializableWalletPolicyRule, WalletPolicyAdminState } from '@hd-wallet/wallet-service';
import type { Hex, TransactionSerializable, TypedData } from 'viem';

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: WalletErrorCode; message: string; retryAfterMs?: number } };

export type WalletLocalClientOptions = {
  baseUrl: string;
  token: string;
  fetch?: typeof fetch;
  autoConnectEvents?: boolean;
  eventTransport?: 'sse' | 'websocket';
  eventReconnectMs?: number;
};

export type AddLocalChainInput = WalletChainInfo & { rpcUrl: string };

export type WalletLocalApprovalApi = {
  current(): Promise<ApprovalRequest | null>;
  approve(requestId: string): Promise<{ ok: true }>;
  reject(requestId: string): Promise<{ ok: true }>;
  subscribe(listener: (request: ApprovalRequest | null) => void): () => void;
};

export type WalletLocalPolicyApi = {
  get(): Promise<WalletPolicyAdminState>;
  set(state: WalletPolicyAdminState): Promise<WalletPolicyAdminState>;
  setEnabled(enabled: boolean): Promise<WalletPolicyAdminState>;
  getRule(ruleId: string): Promise<SerializableWalletPolicyRule>;
  saveRule(rule: SerializableWalletPolicyRule): Promise<WalletPolicyAdminState>;
  updateRule(ruleId: string, rule: SerializableWalletPolicyRule): Promise<WalletPolicyAdminState>;
  removeRule(ruleId: string): Promise<WalletPolicyAdminState>;
};

export type WalletLocalClient = Omit<WalletService, 'chain'> & {
  local: {
    pairingInfo(): Promise<{ baseUrl: string; allowedOrigins: string[]; tokenSource: string; pairingUri?: string }>;
    config(): Promise<{ host: string; port: number; vaultDir: string; configFile: string; allowedOrigins: string[]; chains: WalletChainInfo[]; defaultChainId?: number; approvalUiUrl?: string; autoOpenApprovalUi: boolean; policy: WalletPolicyAdminState }>;
    setAllowedOrigins(allowedOrigins: string[]): Promise<{ allowedOrigins: string[] }>;
    rotateToken(): Promise<{ token: string; persistent: boolean }>;
    policy: WalletLocalPolicyApi;
  };
  chain: Omit<WalletService['chain'], 'addChain'> & {
    addChain(input: AddLocalChainInput): Promise<WalletChainInfo>;
  };
  approvals: WalletLocalApprovalApi;
  connectEvents(): () => void;
  disconnectEvents(): void;
  request<T = unknown>(method: string, path: string, body?: unknown): Promise<T>;
};

type FetchLike = typeof fetch;

type WalletEventEnvelope = {
  type: 'wallet-event';
  event: WalletServiceEvent;
};

type ApprovalEventEnvelope = {
  type: 'approval-request';
  request: ApprovalRequest | null;
};

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

function stringifyJson(value: unknown): string {
  return JSON.stringify(value, (_key, current) => typeof current === 'bigint' ? current.toString() : current);
}

async function decodeJson<T>(response: Response): Promise<ApiResult<T>> {
  const text = await response.text();
  if (!text) throw new WalletError('BAD_REQUEST', 'Empty local-service response');
  return JSON.parse(text) as ApiResult<T>;
}

function parseSerializedBigInt(value: unknown, field: string): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
  throw new WalletError('BAD_REQUEST', `Invalid local-service bigint field: ${field}`);
}

function reviveBigIntField<T extends object>(value: T, field: string): T {
  return {
    ...value,
    [field]: parseSerializedBigInt((value as Record<string, unknown>)[field], field)
  };
}

function reviveHdDiscoveryResult(result: HdDiscoveryResult): HdDiscoveryResult {
  return {
    ...result,
    candidates: result.candidates.map((candidate) => reviveBigIntField(candidate, 'balance'))
  };
}

function throwApiError(error: ApiResult<unknown> & { ok: false }): never {
  throw new WalletError(error.error.code, error.error.message, { retryAfterMs: error.error.retryAfterMs });
}

function queryString(input: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const raw = params.toString();
  return raw ? `?${raw}` : '';
}

function parseSseChunk(buffer: string, emit: (event: string, data: string) => void): string {
  let remaining = buffer;
  let index: number;
  while ((index = remaining.indexOf('\n\n')) >= 0) {
    const rawEvent = remaining.slice(0, index);
    remaining = remaining.slice(index + 2);
    let event = 'message';
    const dataLines: string[] = [];
    for (const rawLine of rawEvent.split('\n')) {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) event = line.slice(6).trim();
      if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    if (dataLines.length) emit(event, dataLines.join('\n'));
  }
  return remaining;
}


export function parseWalletLocalPairingUri(uri: string): { baseUrl: string; token: string } {
  const url = new URL(uri.trim());
  const baseUrl = url.searchParams.get('baseUrl');
  const token = url.searchParams.get('token');
  if (url.protocol !== 'hd-wallet:' || url.hostname !== 'pair' || !baseUrl || !token) {
    throw new WalletError('BAD_REQUEST', 'Invalid HD Wallet pairing URI');
  }
  return { baseUrl, token };
}

export function createWalletLocalClient(options: WalletLocalClientOptions): WalletLocalClient {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const fetchImpl: FetchLike = options.fetch ?? globalThis.fetch.bind(globalThis);
  const serviceListeners = new Set<WalletServiceEventListener>();
  const namedServiceListeners = new Map<WalletServiceEventName, Set<WalletServiceEventListener>>();
  const approvalListeners = new Set<(request: ApprovalRequest | null) => void>();
  const providerListeners = new Map<string, Set<(payload: unknown) => void>>();
  let eventAbort: AbortController | null = null;
  let eventWebSocket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let manualDisconnect = false;

  async function request<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${options.token}`
    };
    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = stringifyJson(body);
    }
    const response = await fetchImpl(`${baseUrl}${path}`, init);
    const result = await decodeJson<T>(response);
    if (!result.ok) throwApiError(result);
    return result.data;
  }

  function emitProviderEvent(event: string, payload: unknown): void {
    const listeners = providerListeners.get(event);
    if (!listeners) return;
    for (const listener of listeners) listener(payload);
  }

  function emitWalletEvent(event: WalletServiceEvent): void {
    const named = namedServiceListeners.get(event.type);
    if (named) for (const listener of named) listener(event as never);
    for (const listener of serviceListeners) listener(event);
    if (event.type === 'accountsChanged') emitProviderEvent('accountsChanged', event.accounts.map((account) => account.address));
    if (event.type === 'chainChanged') emitProviderEvent('chainChanged', event.chain?.chainId ? `0x${event.chain.chainId.toString(16)}` : null);
  }

  function emitApproval(request: ApprovalRequest | null): void {
    for (const listener of approvalListeners) listener(request);
  }

  function handleEventEnvelope(rawData: string): void {
    const data = JSON.parse(rawData) as WalletEventEnvelope | ApprovalEventEnvelope | { type: 'service-status'; status: string };
    if (data.type === 'wallet-event') emitWalletEvent(data.event);
    if (data.type === 'approval-request') emitApproval(data.request);
  }

  function handleSseEvent(_eventName: string, rawData: string): void {
    handleEventEnvelope(rawData);
  }

  function hasEventSubscribers(): boolean {
    return serviceListeners.size > 0 || namedServiceListeners.size > 0 || approvalListeners.size > 0 || providerListeners.size > 0;
  }

  function scheduleReconnect(): void {
    if (manualDisconnect || !hasEventSubscribers() || reconnectTimer) return;
    const delay = options.eventReconnectMs ?? 1_000;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!manualDisconnect && hasEventSubscribers()) connectEvents();
    }, delay);
  }

  function websocketEventsUrl(): string {
    const url = new URL(`${baseUrl}/events`);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('token', options.token);
    return url.toString();
  }

  function connectWebSocketEvents(): () => void {
    manualDisconnect = false;
    if (eventWebSocket) return disconnectEvents;
    if (!globalThis.WebSocket) throw new WalletError('BAD_REQUEST', 'WebSocket is not available in this runtime');
    const socket = new WebSocket(websocketEventsUrl());
    eventWebSocket = socket;
    socket.onmessage = (event) => {
      if (typeof event.data === 'string') handleEventEnvelope(event.data);
    };
    socket.onclose = () => {
      if (eventWebSocket === socket) eventWebSocket = null;
      scheduleReconnect();
    };
    socket.onerror = () => {
      if (eventWebSocket === socket) eventWebSocket = null;
      scheduleReconnect();
    };
    return disconnectEvents;
  }

  function connectSseEvents(): () => void {
    manualDisconnect = false;
    if (eventAbort) return disconnectEvents;
    const abort = new AbortController();
    eventAbort = abort;
    void (async () => {
      const response = await fetchImpl(`${baseUrl}/events`, {
        method: 'GET',
        headers: {
          authorization: `Bearer ${options.token}`,
          accept: 'text/event-stream'
        },
        signal: abort.signal
      });
      if (!response.ok || !response.body) {
        throw new WalletError('BAD_REQUEST', `Unable to connect local-service events: HTTP ${response.status}`);
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (!abort.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer = parseSseChunk(buffer + decoder.decode(value, { stream: true }), handleSseEvent);
      }
    })().catch((error) => {
      if (!abort.signal.aborted) {
        scheduleReconnect();
      }
    }).finally(() => {
      if (eventAbort === abort) {
        eventAbort = null;
        scheduleReconnect();
      }
    });
    return disconnectEvents;
  }

  function connectEvents(): () => void {
    return options.eventTransport === 'websocket' ? connectWebSocketEvents() : connectSseEvents();
  }

  function disconnectEvents(): void {
    manualDisconnect = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = null;
    eventAbort?.abort();
    eventAbort = null;
    eventWebSocket?.close();
    eventWebSocket = null;
  }

  function maybeConnectEvents(): void {
    if (options.autoConnectEvents !== false) connectEvents();
  }

  const events: WalletService['events'] = {
    on(type, listener) {
      const listeners = namedServiceListeners.get(type) ?? new Set<WalletServiceEventListener>();
      listeners.add(listener as WalletServiceEventListener);
      namedServiceListeners.set(type, listeners);
      maybeConnectEvents();
      return () => {
        listeners.delete(listener as WalletServiceEventListener);
        if (!listeners.size) namedServiceListeners.delete(type);
      };
    },
    subscribe(listener) {
      serviceListeners.add(listener);
      maybeConnectEvents();
      return () => {
        serviceListeners.delete(listener);
      };
    }
  };

  const client: WalletLocalClient = {
    request,
    connectEvents,
    disconnectEvents,
    events,
    local: {
      pairingInfo: () => request('GET', '/auth/pairing-info'),
      config: () => request('GET', '/config'),
      setAllowedOrigins: (allowedOrigins) => request('POST', '/config/allowed-origins', { allowedOrigins }),
      async rotateToken() {
        const result = await request<{ token: string; persistent: boolean }>('POST', '/auth/token/rotate', {});
        options.token = result.token;
        return result;
      },
      policy: {
        get: () => request('GET', '/policy'),
        set: (state) => request('PUT', '/policy', state),
        setEnabled: (enabled) => request('PATCH', '/policy/enabled', { enabled }),
        getRule: (ruleId) => request('GET', `/policy/rules/${encodeURIComponent(ruleId)}`),
        saveRule: (rule) => request('POST', '/policy/rules', rule),
        updateRule: (ruleId, rule) => request('PATCH', `/policy/rules/${encodeURIComponent(ruleId)}`, rule),
        removeRule: (ruleId) => request('DELETE', `/policy/rules/${encodeURIComponent(ruleId)}`, {})
      }
    },
    approvals: {
      current: () => request('GET', '/approvals/current'),
      approve: (requestId) => request('POST', `/approvals/${encodeURIComponent(requestId)}/approve`, {}),
      reject: (requestId) => request('POST', `/approvals/${encodeURIComponent(requestId)}/reject`, {}),
      subscribe(listener) {
        approvalListeners.add(listener);
        maybeConnectEvents();
        return () => approvalListeners.delete(listener);
      }
    },
    auth: {
      async isInitialized() {
        const state = await request<{ initialized: boolean }>('GET', '/auth/state');
        return state.initialized;
      },
      async isUnlocked() {
        const state = await request<{ unlocked: boolean }>('GET', '/auth/state');
        return state.unlocked;
      },
      setup: (input) => request('POST', '/auth/setup', input),
      setupFromMnemonic: (input) => request('POST', '/auth/setup-from-mnemonic', input),
      unlock: (input) => request('POST', '/auth/unlock', input),
      unlockWithSecureUnlock: () => request('POST', '/auth/unlock-secure', {}),
      lock: () => request('POST', '/auth/lock', {}),
      changePassword: (input) => request('POST', '/auth/change-password', input),
      resetDevice: (input) => request('POST', '/auth/reset', input),
      async isSecureUnlockEnabled() {
        const state = await request<{ secureUnlockEnabled: boolean }>('GET', '/auth/state');
        return state.secureUnlockEnabled;
      },
      enableSecureUnlock: (input) => request('POST', '/auth/secure/enable', input),
      disableSecureUnlock: () => request('POST', '/auth/secure/disable', {}),
      async isBackedUp() {
        const state = await request<{ backedUp: boolean }>('GET', '/auth/state');
        return state.backedUp;
      },
      async peekMnemonicForBackup(input) {
        const result = await request<{ mnemonic: string }>('POST', '/auth/backup/peek', input);
        return result.mnemonic;
      },
      confirmBackup: (input) => request('POST', '/auth/backup/confirm', input ?? {})
    },
    accounts: {
      listAccounts: (input) => request('GET', `/accounts${queryString({ includeHidden: input?.includeHidden })}`),
      selectedAccount: () => request('GET', '/accounts/selected'),
      selectAccount: (input) => request('POST', '/accounts/select', input),
      createHdAccount: (input) => request('POST', '/accounts/hd', input ?? {}),
      discoverHdAccounts: async (input) => reviveHdDiscoveryResult(await request<HdDiscoveryResult>('POST', '/accounts/discover-hd', input ?? {})),
      recoverHdAccounts: (input) => request('POST', '/accounts/recover-hd', input),
      importPrivateKey: (input) => request('POST', '/accounts/import-private-key', input),
      addWatchAccount: (input) => request('POST', '/accounts/watch', input),
      addHardwareAccount: (input) => request('POST', '/accounts/hardware', input),
      addAgentAccount: (input) => request('POST', '/accounts/agent', input),
      renameAccount: (input) => request('PATCH', `/accounts/${encodeURIComponent(input.accountId)}/name`, { name: input.name }),
      hideAccount: (input) => request('PATCH', `/accounts/${encodeURIComponent(input.accountId)}/hidden`, { hidden: input.hidden }),
      removeImportedAccount: (input) => request('DELETE', `/accounts/imported/${encodeURIComponent(input.accountId)}`, { password: input.password }),
      removeWatchAccount: (input) => request('DELETE', `/accounts/watch/${encodeURIComponent(input.accountId)}`, {}),
      removeHardwareAccount: (input) => request('DELETE', `/accounts/hardware/${encodeURIComponent(input.accountId)}`, {}),
      removeAgentAccount: (input) => request('DELETE', `/accounts/agent/${encodeURIComponent(input.accountId)}`, {}),
      exportPrivateKey: (input) => request('POST', '/accounts/export-private-key', input)
    },
    sign: {
      signMessage: (input: WalletSignMessageInput) => request<Hex>('POST', '/sign/message', input),
      signTypedData: <typedData extends TypedData | Record<string, unknown>, primaryType extends keyof typedData | 'EIP712Domain'>(input: WalletSignTypedDataInput<typedData, primaryType>) => request<Hex>('POST', '/sign/typed-data', input),
      signTransaction: <transaction extends TransactionSerializable = TransactionSerializable>(input: WalletSignTransactionInput<transaction>) => request<Hex>('POST', '/sign/transaction', input)
    },
    chain: {
      listChains: () => request('GET', '/chains'),
      selectedChain: () => request('GET', '/chains/selected'),
      addChain: (input) => request('POST', '/chains', input),
      removeChain: (input) => request('DELETE', '/chains', input),
      selectChain: (input) => request('POST', '/chains/select', input),
      getBalance: async (input) => reviveBigIntField(await request<WalletBalanceResult>('POST', '/chains/balance', input ?? {}), 'balance'),
      transferNative: (input) => request('POST', '/chains/transfer-native', input)
    },
    tokens: {
      getBalance: async (input) => reviveBigIntField(await request<WalletTokenBalanceResult>('POST', '/tokens/balance', input), 'balance'),
      transfer: async (input) => reviveBigIntField(await request<WalletTokenTransferResult>('POST', '/tokens/transfer', input), 'amount')
    },
    activity: {
      list: (input?: WalletActivityListInput) => request<WalletActivityRecord[]>('GET', `/activity${queryString(input ?? {})}`),
      clear: (input) => request('DELETE', '/activity', input ?? {})
    },
    provider: {
      request: <Result = unknown>(providerRequest: WalletProviderRequest) => request<Result>('POST', '/provider/request', providerRequest),
      on(event, listener) {
        const listeners = providerListeners.get(event) ?? new Set<(payload: unknown) => void>();
        listeners.add(listener);
        providerListeners.set(event, listeners);
        maybeConnectEvents();
      },
      removeListener(event, listener) {
        const listeners = providerListeners.get(event);
        if (!listeners) return;
        listeners.delete(listener);
        if (!listeners.size) providerListeners.delete(event);
      }
    },
    touch() {
      void request('GET', '/auth/state');
    },
    setAutoLockMinutes() {
      // Daemon auto-lock is configured process-wide at startup.
    }
  };

  return client;
}

export { createWalletLocalIpcFetch, type WalletLocalIpcRequest, type WalletLocalIpcTransport } from './ipc';
