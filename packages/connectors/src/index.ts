import type {
  WalletProviderApi,
  WalletProviderEventListener,
  WalletProviderEventName,
  WalletProviderRequest,
  WalletRequestContext
} from '@hd-wallet/shared';
import { custom } from 'viem';

export type Eip1193Provider = {
  request<Result = unknown>(request: WalletProviderRequest): Promise<Result>;
  on(event: WalletProviderEventName | string, listener: WalletProviderEventListener): void;
  removeListener(event: WalletProviderEventName | string, listener: WalletProviderEventListener): void;
};

export type HdWalletProviderOptions = {
  provider: WalletProviderApi;
  context?: WalletRequestContext | (() => WalletRequestContext | undefined);
};

export function createHdWalletProvider(options: HdWalletProviderOptions): Eip1193Provider {
  function context(): WalletRequestContext | undefined {
    return typeof options.context === 'function' ? options.context() : options.context;
  }

  return {
    request(request) {
      return options.provider.request({
        ...request,
        context: request.context ?? context()
      });
    },
    on(event, listener) {
      options.provider.on(event as WalletProviderEventName, listener);
    },
    removeListener(event, listener) {
      options.provider.removeListener(event as WalletProviderEventName, listener);
    }
  };
}

export type CreateHdWalletViemTransportOptions = {
  provider: Eip1193Provider;
  config?: NonNullable<Parameters<typeof custom>[1]>;
};

export function createHdWalletViemTransport(options: Eip1193Provider | CreateHdWalletViemTransportOptions): ReturnType<typeof custom> {
  const provider = 'provider' in options ? options.provider : options;
  const config = 'provider' in options ? options.config : undefined;
  return custom(provider, {
    key: 'hd-wallet',
    name: 'HD Wallet Service Kit',
    ...config
  });
}

export type Eip6963ProviderInfo = {
  uuid: string;
  name: string;
  icon: string;
  rdns: string;
};

export type Eip6963ProviderDetail = {
  info: Eip6963ProviderInfo;
  provider: Eip1193Provider;
};

export type AnnounceEip6963Options = {
  provider: Eip1193Provider;
  info?: Partial<Eip6963ProviderInfo>;
  target?: Pick<Window, 'addEventListener' | 'removeEventListener' | 'dispatchEvent'>;
};

export const DEFAULT_EIP6963_INFO: Eip6963ProviderInfo = {
  uuid: '35093d6a-52d8-4f0c-9f5e-000000000001',
  name: 'HD Wallet Service Kit',
  icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="%232f6f4e"/><path d="M18 24h28v19H18z" fill="white" opacity=".92"/><path d="M22 20h20v7H22z" fill="white" opacity=".72"/><circle cx="43" cy="33" r="3" fill="%232f6f4e"/></svg>',
  rdns: 'io.hd-wallet.service-kit'
};

export function announceEip6963Provider(options: AnnounceEip6963Options): () => void {
  const target = options.target ?? (typeof window !== 'undefined' ? window : undefined);
  if (!target) return () => undefined;

  const detail: Eip6963ProviderDetail = {
    info: { ...DEFAULT_EIP6963_INFO, ...options.info },
    provider: options.provider
  };
  const announce = () => target.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
  const onRequest = () => announce();
  target.addEventListener('eip6963:requestProvider', onRequest);
  announce();
  return () => {
    target.removeEventListener('eip6963:requestProvider', onRequest);
  };
}

export type WagmiCreateConnector = (setup: (config: unknown) => Record<string, unknown>) => unknown;

export type CreateHdWalletWagmiConnectorOptions = {
  provider: Eip1193Provider;
  id?: string;
  name?: string;
  type?: string;
};

export function createHdWalletWagmiConnector(
  createConnector: WagmiCreateConnector,
  options: CreateHdWalletWagmiConnectorOptions
): unknown {
  const id = options.id ?? 'hdWallet';
  const name = options.name ?? 'HD Wallet';
  const type = options.type ?? 'hd-wallet';

  return createConnector(() => ({
    id,
    name,
    type,
    async connect() {
      const accounts = await options.provider.request<`0x${string}`[]>({ method: 'eth_requestAccounts' });
      const chainIdHex = await options.provider.request<string>({ method: 'eth_chainId' });
      return { accounts, chainId: Number.parseInt(chainIdHex, 16) };
    },
    async disconnect() {
      // The embedded wallet keeps authorization inside wallet-service.
    },
    async getAccounts() {
      return options.provider.request<`0x${string}`[]>({ method: 'eth_accounts' });
    },
    async getChainId() {
      const chainIdHex = await options.provider.request<string>({ method: 'eth_chainId' });
      return Number.parseInt(chainIdHex, 16);
    },
    async getProvider() {
      return options.provider;
    },
    async isAuthorized() {
      return (await options.provider.request<`0x${string}`[]>({ method: 'eth_accounts' })).length > 0;
    },
    onAccountsChanged(accounts: string[]) {
      return accounts;
    },
    onChainChanged(chainId: string) {
      return Number.parseInt(chainId, 16);
    }
  }));
}

export type CreateHdWalletRainbowKitWalletOptions = CreateHdWalletWagmiConnectorOptions & {
  iconUrl?: string;
  iconBackground?: string;
};

export function createHdWalletRainbowKitWallet(options: CreateHdWalletRainbowKitWalletOptions): Record<string, unknown> {
  return {
    id: options.id ?? 'hdWallet',
    name: options.name ?? 'HD Wallet',
    iconUrl: options.iconUrl ?? DEFAULT_EIP6963_INFO.icon,
    iconBackground: options.iconBackground ?? '#ffffff',
    createConnector: (createConnector: WagmiCreateConnector) => ({
      connector: createHdWalletWagmiConnector(createConnector, options)
    })
  };
}

export type WalletConnectSessionRequestEvent = {
  id: number;
  topic: string;
  params: {
    chainId?: string;
    request: {
      method: string;
      params?: unknown[] | Record<string, unknown>;
    };
  };
};

export type WalletConnectResponse = {
  id: number;
  jsonrpc: '2.0';
  result?: unknown;
  error?: {
    code: number;
    message: string;
  };
};

export async function handleWalletConnectSessionRequest(
  event: WalletConnectSessionRequestEvent,
  provider: Eip1193Provider,
  context?: WalletRequestContext
): Promise<WalletConnectResponse> {
  try {
    const result = await provider.request({
      method: event.params.request.method,
      params: event.params.request.params,
      context
    });
    return { id: event.id, jsonrpc: '2.0', result };
  } catch (error) {
    return {
      id: event.id,
      jsonrpc: '2.0',
      error: {
        code: (error as { code?: string }).code === 'USER_REJECTED' ? 4001 : -32000,
        message: (error as { message?: string }).message ?? 'WalletConnect request failed'
      }
    };
  }
}

export type WalletConnectWalletKitLike = {
  on(event: 'session_request', listener: (event: WalletConnectSessionRequestEvent) => void): void;
  off?(event: 'session_request', listener: (event: WalletConnectSessionRequestEvent) => void): void;
  respondSessionRequest(input: { topic: string; response: WalletConnectResponse }): Promise<void>;
};

export function bridgeWalletConnectWalletKit(input: {
  walletKit: WalletConnectWalletKitLike;
  provider: Eip1193Provider;
  context?: WalletRequestContext | ((event: WalletConnectSessionRequestEvent) => WalletRequestContext | undefined);
}): () => void {
  const listener = (event: WalletConnectSessionRequestEvent) => {
    const context = typeof input.context === 'function' ? input.context(event) : input.context;
    void handleWalletConnectSessionRequest(event, input.provider, context)
      .then((response) => input.walletKit.respondSessionRequest({ topic: event.topic, response }));
  };
  input.walletKit.on('session_request', listener);
  return () => input.walletKit.off?.('session_request', listener);
}

export type WalletConnectPairingStatus =
  | 'idle'
  | 'pairing'
  | 'proposal'
  | 'approved'
  | 'rejected'
  | 'disconnected'
  | 'failed';

export type WalletConnectDappMetadata = {
  name?: string;
  description?: string;
  url?: string;
  icons?: string[];
};

export type WalletConnectSessionProposal = {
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

export type WalletConnectSession = {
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

export type WalletConnectRequestRecord = {
  id: string | number;
  topic: string;
  method: string;
  chainId?: string;
  status: 'pending' | 'approved' | 'rejected' | 'responded' | 'failed';
  createdAt: number;
  updatedAt?: number;
  error?: string;
};

export type WalletConnectPairingState = {
  status: WalletConnectPairingStatus;
  error?: string;
  proposals: WalletConnectSessionProposal[];
  sessions: WalletConnectSession[];
  requests: WalletConnectRequestRecord[];
};

export type WalletConnectPairingListener = (state: WalletConnectPairingState) => void;

export type WalletConnectPairInput = {
  uri: string;
  metadata?: WalletConnectDappMetadata;
  chains?: string[];
  methods?: string[];
  events?: string[];
};

export type WalletConnectPairingController = {
  getState(): WalletConnectPairingState;
  subscribe(listener: WalletConnectPairingListener): () => void;
  pair(input: string | WalletConnectPairInput): Promise<WalletConnectSessionProposal>;
  approve(proposalId: string): Promise<WalletConnectSession>;
  reject(proposalId: string): Promise<void>;
  disconnect(topic: string): Promise<void>;
};

export type MemoryWalletConnectPairingControllerOptions = {
  now?: () => number;
  createId?: (prefix: string) => string;
  defaultMetadata?: WalletConnectDappMetadata;
  defaultChains?: string[];
  defaultMethods?: string[];
  defaultEvents?: string[];
  maxRequestHistory?: number;
};

export type MemoryWalletConnectPairingController = WalletConnectPairingController & {
  recordRequest(input: Omit<WalletConnectRequestRecord, 'createdAt' | 'status'> & {
    status?: WalletConnectRequestRecord['status'];
    createdAt?: number;
  }): WalletConnectRequestRecord;
  updateRequest(input: {
    id: string | number;
    topic: string;
    status: WalletConnectRequestRecord['status'];
    error?: string;
  }): void;
  reset(): void;
};

const DEFAULT_WALLET_CONNECT_CHAINS = ['eip155:1', 'eip155:97'];
const DEFAULT_WALLET_CONNECT_METHODS = [
  'eth_sendTransaction',
  'personal_sign',
  'eth_signTypedData_v4',
  'wallet_switchEthereumChain'
];
const DEFAULT_WALLET_CONNECT_EVENTS = ['accountsChanged', 'chainChanged'];

function cloneWalletConnectState(state: WalletConnectPairingState): WalletConnectPairingState {
  return {
    ...state,
    proposals: state.proposals.map((proposal) => ({ ...proposal, chains: [...proposal.chains], methods: [...proposal.methods], events: [...proposal.events] })),
    sessions: state.sessions.map((session) => ({ ...session, chains: [...session.chains], methods: [...session.methods], events: [...session.events] })),
    requests: state.requests.map((request) => ({ ...request }))
  };
}

function readWalletConnectUriParam(search: string, key: string): string | undefined {
  try {
    const value = new URLSearchParams(search).get(key);
    return value?.trim() || undefined;
  } catch {
    return undefined;
  }
}

function parseWalletConnectUri(uri: string): { pairingTopic: string; version: string; query: string } {
  const trimmed = uri.trim();
  const match = /^wc:([^@?]+)@([^?]+)(?:\?(.*))?$/.exec(trimmed);
  if (!match) throw new Error('WalletConnect URI must look like wc:<topic>@2?...');
  if (match[2] !== '2') throw new Error(`Unsupported WalletConnect version ${match[2]}. Only v2 pairing URIs are supported.`);
  return {
    pairingTopic: match[1],
    version: match[2],
    query: match[3] ?? ''
  };
}

function normalizeWalletConnectPairInput(input: string | WalletConnectPairInput): WalletConnectPairInput {
  return typeof input === 'string' ? { uri: input } : input;
}

function metadataFromPairInput(input: WalletConnectPairInput, query: string, fallback?: WalletConnectDappMetadata): WalletConnectDappMetadata {
  const queryIcon = readWalletConnectUriParam(query, 'icon');
  return {
    ...fallback,
    ...(input.metadata ?? {}),
    ...(readWalletConnectUriParam(query, 'name') ? { name: readWalletConnectUriParam(query, 'name') } : {}),
    ...(readWalletConnectUriParam(query, 'description') ? { description: readWalletConnectUriParam(query, 'description') } : {}),
    ...(readWalletConnectUriParam(query, 'url') ? { url: readWalletConnectUriParam(query, 'url') } : {}),
    ...(queryIcon ? { icons: [queryIcon] } : {})
  };
}

export function createMemoryWalletConnectPairingController(
  options: MemoryWalletConnectPairingControllerOptions = {}
): MemoryWalletConnectPairingController {
  const now = options.now ?? (() => Date.now());
  const createId = options.createId ?? ((prefix: string) => `${prefix}-${now()}-${Math.random().toString(36).slice(2, 10)}`);
  const maxRequestHistory = options.maxRequestHistory ?? 20;
  const listeners = new Set<WalletConnectPairingListener>();
  let state: WalletConnectPairingState = {
    status: 'idle',
    proposals: [],
    sessions: [],
    requests: []
  };

  function emit(): void {
    const snapshot = cloneWalletConnectState(state);
    for (const listener of listeners) listener(snapshot);
  }

  function setState(next: Partial<WalletConnectPairingState>): void {
    state = {
      ...state,
      ...next,
      ...(next.error === undefined ? { error: undefined } : {})
    };
    emit();
  }

  function proposalById(proposalId: string): WalletConnectSessionProposal {
    const proposal = state.proposals.find((candidate) => candidate.id === proposalId);
    if (!proposal) throw new Error('WalletConnect proposal not found.');
    return proposal;
  }

  return {
    getState() {
      return cloneWalletConnectState(state);
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(cloneWalletConnectState(state));
      return () => {
        listeners.delete(listener);
      };
    },
    async pair(rawInput) {
      const input = normalizeWalletConnectPairInput(rawInput);
      setState({ status: 'pairing', error: undefined });
      try {
        const parsed = parseWalletConnectUri(input.uri);
        const metadata = metadataFromPairInput(input, parsed.query, options.defaultMetadata);
        const proposal: WalletConnectSessionProposal = {
          id: createId('proposal'),
          uri: input.uri.trim(),
          pairingTopic: parsed.pairingTopic,
          name: metadata.name ?? 'WalletConnect dApp',
          ...(metadata.url ? { origin: metadata.url } : {}),
          ...(metadata.icons?.[0] ? { icon: metadata.icons[0] } : {}),
          ...(metadata.description ? { description: metadata.description } : {}),
          chains: [...(input.chains ?? options.defaultChains ?? DEFAULT_WALLET_CONNECT_CHAINS)],
          methods: [...(input.methods ?? options.defaultMethods ?? DEFAULT_WALLET_CONNECT_METHODS)],
          events: [...(input.events ?? options.defaultEvents ?? DEFAULT_WALLET_CONNECT_EVENTS)],
          createdAt: now()
        };
        state = {
          ...state,
          status: 'proposal',
          error: undefined,
          proposals: [proposal, ...state.proposals.filter((candidate) => candidate.pairingTopic !== proposal.pairingTopic)]
        };
        emit();
        return { ...proposal, chains: [...proposal.chains], methods: [...proposal.methods], events: [...proposal.events] };
      } catch (error) {
        setState({
          status: 'failed',
          error: (error as { message?: string }).message ?? 'WalletConnect pairing failed.'
        });
        throw error;
      }
    },
    async approve(proposalId) {
      const proposal = proposalById(proposalId);
      const session: WalletConnectSession = {
        topic: proposal.pairingTopic || createId('session'),
        proposalId: proposal.id,
        name: proposal.name,
        ...(proposal.origin ? { origin: proposal.origin } : {}),
        ...(proposal.icon ? { icon: proposal.icon } : {}),
        ...(proposal.description ? { description: proposal.description } : {}),
        chains: [...proposal.chains],
        methods: [...proposal.methods],
        events: [...proposal.events],
        connectedAt: now()
      };
      state = {
        ...state,
        status: 'approved',
        error: undefined,
        proposals: state.proposals.filter((candidate) => candidate.id !== proposalId),
        sessions: [session, ...state.sessions.filter((candidate) => candidate.topic !== session.topic)]
      };
      emit();
      return { ...session, chains: [...session.chains], methods: [...session.methods], events: [...session.events] };
    },
    async reject(proposalId) {
      proposalById(proposalId);
      state = {
        ...state,
        status: 'rejected',
        error: undefined,
        proposals: state.proposals.filter((candidate) => candidate.id !== proposalId)
      };
      emit();
    },
    async disconnect(topic) {
      state = {
        ...state,
        status: 'disconnected',
        error: undefined,
        sessions: state.sessions.filter((session) => session.topic !== topic)
      };
      emit();
    },
    recordRequest(input) {
      const record: WalletConnectRequestRecord = {
        ...input,
        status: input.status ?? 'pending',
        createdAt: input.createdAt ?? now()
      };
      state = {
        ...state,
        requests: [record, ...state.requests].slice(0, maxRequestHistory)
      };
      emit();
      return { ...record };
    },
    updateRequest(input) {
      state = {
        ...state,
        requests: state.requests.map((record) => {
          if (record.id !== input.id || record.topic !== input.topic) return record;
          return {
            ...record,
            status: input.status,
            updatedAt: now(),
            ...(input.error ? { error: input.error } : { error: undefined })
          };
        })
      };
      emit();
    },
    reset() {
      state = {
        status: 'idle',
        proposals: [],
        sessions: [],
        requests: []
      };
      emit();
    }
  };
}

export type WalletConnectNamespaceConfig = {
  chains?: string[];
  methods?: string[];
  events?: string[];
  accounts?: string[];
};

export type WalletConnectSessionProposalEvent = {
  id: number;
  params: {
    proposer?: {
      metadata?: WalletConnectDappMetadata;
    };
    requiredNamespaces?: Record<string, WalletConnectNamespaceConfig>;
    optionalNamespaces?: Record<string, WalletConnectNamespaceConfig>;
  };
};

export type WalletConnectWalletKitSession = {
  topic: string;
  expiry?: number;
  peer?: {
    metadata?: WalletConnectDappMetadata;
  };
  namespaces?: Record<string, WalletConnectNamespaceConfig>;
};

export type WalletConnectWalletKitPairingLike = WalletConnectWalletKitLike & {
  on(event: 'session_request', listener: (event: WalletConnectSessionRequestEvent) => void): void;
  on(event: 'session_proposal', listener: (event: WalletConnectSessionProposalEvent) => void): void;
  on(event: 'session_delete', listener: (event: { topic: string }) => void): void;
  off?(event: 'session_request', listener: (event: WalletConnectSessionRequestEvent) => void): void;
  off?(event: 'session_proposal', listener: (event: WalletConnectSessionProposalEvent) => void): void;
  off?(event: 'session_delete', listener: (event: { topic: string }) => void): void;
  pair(input: { uri: string }): Promise<void>;
  approveSession(input: { id: number; namespaces: Record<string, WalletConnectNamespaceConfig> }): Promise<WalletConnectWalletKitSession>;
  rejectSession(input: { id: number; reason: { code: number; message: string } }): Promise<void>;
  disconnectSession(input: { topic: string; reason: { code: number; message: string } }): Promise<void>;
  getActiveSessions?(): Record<string, WalletConnectWalletKitSession>;
};

export type WalletConnectWalletKitPairingControllerOptions = {
  walletKit: WalletConnectWalletKitPairingLike;
  provider?: Eip1193Provider;
  context?: WalletRequestContext | ((event: WalletConnectSessionRequestEvent) => WalletRequestContext | undefined);
  buildNamespaces: (proposal: WalletConnectSessionProposalEvent) => Promise<Record<string, WalletConnectNamespaceConfig>> | Record<string, WalletConnectNamespaceConfig>;
  now?: () => number;
  pairTimeoutMs?: number;
  rejectReason?: { code: number; message: string };
  disconnectReason?: { code: number; message: string };
  maxRequestHistory?: number;
};

export type WalletConnectWalletKitPairingController = WalletConnectPairingController & {
  dispose(): void;
  recordRequest(input: Omit<WalletConnectRequestRecord, 'createdAt' | 'status'> & {
    status?: WalletConnectRequestRecord['status'];
    createdAt?: number;
  }): WalletConnectRequestRecord;
  updateRequest(input: {
    id: string | number;
    topic: string;
    status: WalletConnectRequestRecord['status'];
    error?: string;
  }): void;
};

function namespaceValues(
  namespaces: Record<string, WalletConnectNamespaceConfig> | undefined,
  field: 'chains' | 'methods' | 'events' | 'accounts'
): string[] {
  const values = Object.values(namespaces ?? {}).flatMap((namespace) => namespace[field] ?? []);
  return Array.from(new Set(values));
}

function proposalToPairingProposal(event: WalletConnectSessionProposalEvent, uri = '', now = Date.now()): WalletConnectSessionProposal {
  const metadata = event.params.proposer?.metadata ?? {};
  const namespaces = {
    ...(event.params.requiredNamespaces ?? {}),
    ...(event.params.optionalNamespaces ?? {})
  };
  return {
    id: String(event.id),
    uri,
    pairingTopic: String(event.id),
    name: metadata.name ?? 'WalletConnect dApp',
    ...(metadata.url ? { origin: metadata.url } : {}),
    ...(metadata.icons?.[0] ? { icon: metadata.icons[0] } : {}),
    ...(metadata.description ? { description: metadata.description } : {}),
    chains: namespaceValues(namespaces, 'chains'),
    methods: namespaceValues(namespaces, 'methods'),
    events: namespaceValues(namespaces, 'events'),
    createdAt: now
  };
}

function walletKitSessionToSession(session: WalletConnectWalletKitSession, proposalId = '', now = Date.now()): WalletConnectSession {
  const metadata = session.peer?.metadata ?? {};
  return {
    topic: session.topic,
    proposalId,
    name: metadata.name ?? 'WalletConnect dApp',
    ...(metadata.url ? { origin: metadata.url } : {}),
    ...(metadata.icons?.[0] ? { icon: metadata.icons[0] } : {}),
    ...(metadata.description ? { description: metadata.description } : {}),
    chains: namespaceValues(session.namespaces, 'chains'),
    methods: namespaceValues(session.namespaces, 'methods'),
    events: namespaceValues(session.namespaces, 'events'),
    connectedAt: now,
    ...(session.expiry ? { expiry: session.expiry } : {})
  };
}

function requestRecordFromWalletConnectEvent(event: WalletConnectSessionRequestEvent, now = Date.now()): WalletConnectRequestRecord {
  return {
    id: event.id,
    topic: event.topic,
    method: event.params.request.method,
    ...(event.params.chainId ? { chainId: event.params.chainId } : {}),
    status: 'pending',
    createdAt: now
  };
}

export function createWalletConnectEip155Namespaces(input: {
  proposal: WalletConnectSessionProposalEvent;
  accounts: `0x${string}`[];
  chains?: string[];
  methods?: string[];
  events?: string[];
}): Record<string, WalletConnectNamespaceConfig> {
  const required = input.proposal.params.requiredNamespaces?.eip155;
  const optional = input.proposal.params.optionalNamespaces?.eip155;
  const chains = input.chains ?? required?.chains ?? optional?.chains ?? DEFAULT_WALLET_CONNECT_CHAINS;
  const methods = Array.from(new Set([...(required?.methods ?? []), ...(optional?.methods ?? []), ...(input.methods ?? [])]));
  const events = Array.from(new Set([...(required?.events ?? []), ...(optional?.events ?? []), ...(input.events ?? [])]));
  return {
    eip155: {
      chains,
      methods: methods.length ? methods : DEFAULT_WALLET_CONNECT_METHODS,
      events: events.length ? events : DEFAULT_WALLET_CONNECT_EVENTS,
      accounts: chains.flatMap((chain) => input.accounts.map((account) => `${chain}:${account}`))
    }
  };
}

export function createWalletConnectWalletKitPairingController(
  options: WalletConnectWalletKitPairingControllerOptions
): WalletConnectWalletKitPairingController {
  const now = options.now ?? (() => Date.now());
  const maxRequestHistory = options.maxRequestHistory ?? 20;
  const listeners = new Set<WalletConnectPairingListener>();
  const proposals = new Map<string, WalletConnectSessionProposalEvent>();
  const pendingPairResolvers: Array<{
    resolve: (proposal: WalletConnectSessionProposal) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
    uri: string;
  }> = [];
  let state: WalletConnectPairingState = {
    status: 'idle',
    proposals: [],
    sessions: Object.values(options.walletKit.getActiveSessions?.() ?? {}).map((session) => walletKitSessionToSession(session, '', now())),
    requests: []
  };

  function emit(): void {
    const snapshot = cloneWalletConnectState(state);
    for (const listener of listeners) listener(snapshot);
  }

  function setState(next: Partial<WalletConnectPairingState>): void {
    state = {
      ...state,
      ...next,
      ...(next.error === undefined ? { error: undefined } : {})
    };
    emit();
  }

  function recordRequest(input: Omit<WalletConnectRequestRecord, 'createdAt' | 'status'> & {
    status?: WalletConnectRequestRecord['status'];
    createdAt?: number;
  }): WalletConnectRequestRecord {
    const record: WalletConnectRequestRecord = {
      ...input,
      status: input.status ?? 'pending',
      createdAt: input.createdAt ?? now()
    };
    state = { ...state, requests: [record, ...state.requests].slice(0, maxRequestHistory) };
    emit();
    return { ...record };
  }

  function updateRequest(input: {
    id: string | number;
    topic: string;
    status: WalletConnectRequestRecord['status'];
    error?: string;
  }): void {
    state = {
      ...state,
      requests: state.requests.map((record) => record.id === input.id && record.topic === input.topic
        ? { ...record, status: input.status, updatedAt: now(), ...(input.error ? { error: input.error } : { error: undefined }) }
        : record)
    };
    emit();
  }

  function onProposal(event: WalletConnectSessionProposalEvent): void {
    const pending = pendingPairResolvers.shift();
    const proposal = proposalToPairingProposal(event, pending?.uri ?? '', now());
    proposals.set(proposal.id, event);
    if (pending) clearTimeout(pending.timer);
    state = {
      ...state,
      status: 'proposal',
      error: undefined,
      proposals: [proposal, ...state.proposals.filter((candidate) => candidate.id !== proposal.id)]
    };
    emit();
    pending?.resolve({ ...proposal, chains: [...proposal.chains], methods: [...proposal.methods], events: [...proposal.events] });
  }

  function onSessionDelete(event: { topic: string }): void {
    state = {
      ...state,
      status: 'disconnected',
      sessions: state.sessions.filter((session) => session.topic !== event.topic)
    };
    emit();
  }

  function onSessionRequest(event: WalletConnectSessionRequestEvent): void {
    recordRequest(requestRecordFromWalletConnectEvent(event, now()));
    if (!options.provider) return;
    const context = typeof options.context === 'function' ? options.context(event) : options.context;
    void handleWalletConnectSessionRequest(event, options.provider, context)
      .then((response) => options.walletKit.respondSessionRequest({ topic: event.topic, response }).then(() => response))
      .then((response) => {
        updateRequest({
          id: event.id,
          topic: event.topic,
          status: response.error ? 'failed' : 'responded',
          ...(response.error ? { error: response.error.message } : {})
        });
      })
      .catch((error) => {
        updateRequest({
          id: event.id,
          topic: event.topic,
          status: 'failed',
          error: (error as { message?: string }).message ?? 'WalletConnect request failed'
        });
      });
  }

  options.walletKit.on('session_proposal', onProposal);
  options.walletKit.on('session_delete', onSessionDelete);
  options.walletKit.on('session_request', onSessionRequest);

  return {
    getState() {
      return cloneWalletConnectState(state);
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(cloneWalletConnectState(state));
      return () => listeners.delete(listener);
    },
    async pair(input) {
      const normalized = normalizeWalletConnectPairInput(input);
      setState({ status: 'pairing', error: undefined });
      return new Promise<WalletConnectSessionProposal>((resolve, reject) => {
        const timer = setTimeout(() => {
          const index = pendingPairResolvers.findIndex((resolver) => resolver.timer === timer);
          if (index >= 0) pendingPairResolvers.splice(index, 1);
          const error = new Error('WalletConnect pairing timed out waiting for a session proposal.');
          setState({ status: 'failed', error: error.message });
          reject(error);
        }, options.pairTimeoutMs ?? 30_000);
        const pending = { resolve, reject, timer, uri: normalized.uri };
        pendingPairResolvers.push(pending);
        void options.walletKit.pair({ uri: normalized.uri }).catch((reason: unknown) => {
          const index = pendingPairResolvers.indexOf(pending);
          if (index < 0) return;
          pendingPairResolvers.splice(index, 1);
          clearTimeout(timer);
          const error = reason instanceof Error ? reason : new Error('WalletConnect pairing failed.');
          setState({ status: 'failed', error: error.message });
          reject(error);
        });
      });
    },
    async approve(proposalId) {
      const proposal = proposals.get(proposalId);
      if (!proposal) throw new Error('WalletConnect proposal not found.');
      const namespaces = await options.buildNamespaces(proposal);
      const approved = await options.walletKit.approveSession({ id: proposal.id, namespaces });
      proposals.delete(proposalId);
      const session = walletKitSessionToSession(approved, proposalId, now());
      state = {
        ...state,
        status: 'approved',
        error: undefined,
        proposals: state.proposals.filter((candidate) => candidate.id !== proposalId),
        sessions: [session, ...state.sessions.filter((candidate) => candidate.topic !== session.topic)]
      };
      emit();
      return { ...session, chains: [...session.chains], methods: [...session.methods], events: [...session.events] };
    },
    async reject(proposalId) {
      const proposal = proposals.get(proposalId);
      if (!proposal) throw new Error('WalletConnect proposal not found.');
      await options.walletKit.rejectSession({
        id: proposal.id,
        reason: options.rejectReason ?? { code: 5000, message: 'User rejected session proposal.' }
      });
      proposals.delete(proposalId);
      state = {
        ...state,
        status: 'rejected',
        error: undefined,
        proposals: state.proposals.filter((candidate) => candidate.id !== proposalId)
      };
      emit();
    },
    async disconnect(topic) {
      await options.walletKit.disconnectSession({
        topic,
        reason: options.disconnectReason ?? { code: 6000, message: 'User disconnected session.' }
      });
      state = {
        ...state,
        status: 'disconnected',
        error: undefined,
        sessions: state.sessions.filter((session) => session.topic !== topic)
      };
      emit();
    },
    recordRequest,
    updateRequest,
    dispose() {
      for (const pending of pendingPairResolvers.splice(0)) {
        clearTimeout(pending.timer);
        pending.reject(new Error('WalletConnect adapter disposed.'));
      }
      options.walletKit.off?.('session_proposal', onProposal);
      options.walletKit.off?.('session_delete', onSessionDelete);
      options.walletKit.off?.('session_request', onSessionRequest);
      listeners.clear();
    }
  };
}
