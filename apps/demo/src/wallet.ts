import {
  IndexedDbStorageAdapter,
  createLocalApprovalController,
  createViemChainClient,
  createViemTokenClient,
  createWalletService,
  type CreateWalletServiceOptions
} from '@hd-wallet/wallet-service';
import { createWalletLocalClient, type WalletLocalClient } from '@hd-wallet/wallet-local-client';
import {
  BSC_TESTNET_CHAIN,
  BUILTIN_ERC20_TOKENS,
  ETHEREUM_CHAIN,
  createCachedTokenPriceAdapter,
  createCoingeckoSimplePriceAdapter,
  type TokenPriceCacheSnapshot,
  type TokenPriceCacheStorage
} from '@hd-wallet/registry';
import { announceEip6963Provider, createHdWalletProvider, createMemoryWalletConnectPairingController } from '@hd-wallet/connectors';
import type { ApprovalRequest, ApprovalResult, WalletApprovalController, WalletApprovalListener, WalletService, Erc20Token, WalletChainConfig } from '@hd-wallet/shared';
import { createPublicClient, http } from 'viem';
import { bscTestnet, mainnet } from 'viem/chains';
import { demoPolicyEngine } from './policy';

type WalletChainClient = NonNullable<CreateWalletServiceOptions['chainClient']>;
type WalletTokenClient = NonNullable<CreateWalletServiceOptions['tokenClient']>;
type Address = `0x${string}`;
type Hex = `0x${string}`;

export type DemoChainConfig = {
  id: number;
  name: string;
  nativeSymbol: string;
  rpcUrl?: string;
  blockExplorerUrl?: string;
  testnet?: boolean;
  builtin?: boolean;
};

export type DemoToken = Erc20Token & {
  builtin?: boolean;
  logoURI?: string;
  priceUsd?: number;
  coingeckoId?: string;
  source?: 'curated' | 'custom' | 'detected';
};

const WEI_PER_ETH = 10n ** 18n;
const DEFAULT_FAUCET_AMOUNT = 3n * WEI_PER_ETH;
const CUSTOM_CHAINS_KEY = 'hd-wallet-demo-custom-chains';
const SELECTED_CHAIN_KEY = 'hd-wallet-demo-selected-chain';
const CUSTOM_TOKENS_KEY = 'hd-wallet-demo-custom-tokens';
const TOKEN_PRICE_CACHE_KEY = 'hd-wallet-demo-token-price-cache';
const ETHEREUM_RPC_URL = import.meta.env.VITE_ETHEREUM_RPC_URL || 'https://ethereum-rpc.publicnode.com';
const BSC_TESTNET_RPC_URL = import.meta.env.VITE_BSC_TESTNET_RPC_URL || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545';
const ERC20_METADATA_ABI = [
  {
    type: 'function',
    name: 'symbol',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'string', name: '' }]
  },
  {
    type: 'function',
    name: 'decimals',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint8', name: '' }]
  },
  {
    type: 'function',
    name: 'name',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'string', name: '' }]
  }
] as const;

export const BUILTIN_CHAINS: DemoChainConfig[] = [
  {
    id: ETHEREUM_CHAIN.chainId,
    name: ETHEREUM_CHAIN.name ?? 'Ethereum',
    nativeSymbol: ETHEREUM_CHAIN.nativeCurrency.symbol,
    rpcUrl: ETHEREUM_RPC_URL,
    blockExplorerUrl: ETHEREUM_CHAIN.blockExplorerUrl,
    builtin: true
  },
  {
    id: BSC_TESTNET_CHAIN.chainId,
    name: BSC_TESTNET_CHAIN.name ?? 'BSC Testnet',
    nativeSymbol: BSC_TESTNET_CHAIN.nativeCurrency.symbol,
    rpcUrl: BSC_TESTNET_RPC_URL,
    blockExplorerUrl: BSC_TESTNET_CHAIN.blockExplorerUrl,
    testnet: BSC_TESTNET_CHAIN.testnet,
    builtin: true
  }
];

export const BUILTIN_TOKENS: DemoToken[] = BUILTIN_ERC20_TOKENS.map((token) => ({
  ...token,
  builtin: true,
  source: token.source ?? 'curated'
}));

function hasStorage(): boolean {
  return typeof globalThis.localStorage !== 'undefined';
}

function readJson<T>(key: string, fallback: T): T {
  if (!hasStorage()) return fallback;
  try {
    const value = globalThis.localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  if (!hasStorage()) return;
  globalThis.localStorage.setItem(key, JSON.stringify(value));
}

function addressKey(address: Address): string {
  return address.toLowerCase();
}

export function demoTokenKey(token: Erc20Token): string {
  return `${token.chainId ?? demoChainRegistry.selectedChainId}:${token.address.toLowerCase()}`;
}

function accountTokenKey(token: Erc20Token, owner: Address): string {
  return `${demoTokenKey(token)}:${owner.toLowerCase()}`;
}

function fallbackHashHex(input: string): Hex {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const chunk = (hash >>> 0).toString(16).padStart(8, '0');
  return `0x${chunk.repeat(8)}` as Hex;
}

async function digestHex(input: string): Promise<Hex> {
  if (!globalThis.crypto?.subtle) return fallbackHashHex(input);

  const encoded = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  const bytes = Array.from(new Uint8Array(digest));
  return `0x${bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('')}` as Hex;
}

function assertAddress(address: string): asserts address is Address {
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) throw new Error('Address must be a 20-byte EVM address.');
}

export function isRealDemoChain(chain: DemoChainConfig): boolean {
  return Boolean(chain.rpcUrl);
}

export function parseUnits(input: string, decimals: number): bigint {
  const value = input.trim();
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) throw new Error('Decimals must be between 0 and 36.');
  const pattern = new RegExp(`^\\d+(\\.\\d{0,${decimals}})?$`);
  if (!pattern.test(value)) throw new Error(`Amount must be a positive decimal with at most ${decimals} fractional digits.`);

  const [whole, fraction = ''] = value.split('.');
  const scale = 10n ** BigInt(decimals);
  const parsed = BigInt(whole || '0') * scale + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0');
  if (parsed <= 0n) throw new Error('Amount must be greater than 0.');
  return parsed;
}

export function formatUnits(value: bigint, decimals: number, fractionDigits = 6): string {
  const sign = value < 0n ? '-' : '';
  const absolute = value < 0n ? -value : value;
  const scale = 10n ** BigInt(decimals);
  const whole = absolute / scale;
  const fraction = absolute % scale;
  if (fraction === 0n) return `${sign}${whole.toString()}`;

  const trimmed = fraction
    .toString()
    .padStart(decimals, '0')
    .slice(0, fractionDigits)
    .replace(/0+$/, '');

  return trimmed ? `${sign}${whole.toString()}.${trimmed}` : `${sign}${whole.toString()}`;
}

export function parseEthToWei(input: string): bigint {
  return parseUnits(input, 18);
}

export function formatWeiToEth(value: bigint, fractionDigits = 6): string {
  return formatUnits(value, 18, fractionDigits);
}

export const demoChainRegistry = {
  customChains: readJson<DemoChainConfig[]>(CUSTOM_CHAINS_KEY, []),
  selectedChainId: readJson<number>(SELECTED_CHAIN_KEY, BUILTIN_CHAINS[1].id),
  listeners: new Set<() => void>(),

  listChains(): DemoChainConfig[] {
    return [...BUILTIN_CHAINS, ...this.customChains].sort((a, b) => Number(Boolean(b.builtin)) - Number(Boolean(a.builtin)) || a.id - b.id);
  },

  selectedChain(): DemoChainConfig {
    const chain = this.listChains().find((candidate) => candidate.id === this.selectedChainId);
    if (chain) return chain;
    this.selectedChainId = BUILTIN_CHAINS[1].id;
    writeJson(SELECTED_CHAIN_KEY, this.selectedChainId);
    return BUILTIN_CHAINS[1];
  },

  selectChain(chainId: number): void {
    if (!this.listChains().some((chain) => chain.id === chainId)) throw new Error('Chain not found.');
    this.selectedChainId = chainId;
    writeJson(SELECTED_CHAIN_KEY, chainId);
    this.emit();
  },

  saveCustomChain(input: Omit<DemoChainConfig, 'builtin'>): DemoChainConfig {
    if (!Number.isInteger(input.id) || input.id <= 0) throw new Error('Chain ID must be a positive integer.');
    if (BUILTIN_CHAINS.some((chain) => chain.id === input.id)) throw new Error('Built-in chains cannot be overwritten.');
    if (!input.name.trim()) throw new Error('Chain name is required.');
    if (!input.nativeSymbol.trim()) throw new Error('Native symbol is required.');

    const chain: DemoChainConfig = {
      id: input.id,
      name: input.name.trim(),
      nativeSymbol: input.nativeSymbol.trim(),
      rpcUrl: input.rpcUrl?.trim() || undefined,
      blockExplorerUrl: input.blockExplorerUrl?.trim() || undefined,
      testnet: input.testnet || undefined
    };
    const existing = this.customChains.findIndex((candidate) => candidate.id === chain.id);
    if (existing >= 0) this.customChains.splice(existing, 1, chain);
    else this.customChains.push(chain);
    writeJson(CUSTOM_CHAINS_KEY, this.customChains);
    this.emit();
    return chain;
  },

  removeCustomChain(chainId: number): void {
    const index = this.customChains.findIndex((chain) => chain.id === chainId);
    if (index < 0) throw new Error('Only custom chains can be removed.');
    this.customChains.splice(index, 1);
    if (this.selectedChainId === chainId) this.selectedChainId = BUILTIN_CHAINS[1].id;
    writeJson(CUSTOM_CHAINS_KEY, this.customChains);
    writeJson(SELECTED_CHAIN_KEY, this.selectedChainId);
    this.emit();
  },

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  },

  emit(): void {
    for (const listener of this.listeners) listener();
  }
};

export function findDemoChain(chainId = demoChainRegistry.selectedChainId): DemoChainConfig | null {
  return demoChainRegistry.listChains().find((chain) => chain.id === chainId) ?? null;
}

export function isRealDemoToken(token: Erc20Token): boolean {
  const chain = findDemoChain(token.chainId);
  return Boolean(chain?.rpcUrl);
}

export function demoTransactionExplorerUrl(chain: DemoChainConfig, hash: Hex): string | null {
  const base = chain.blockExplorerUrl?.trim().replace(/\/+$/, '');
  return base ? `${base}/tx/${hash}` : null;
}

export const demoTokenRegistry = {
  customTokens: readJson<DemoToken[]>(CUSTOM_TOKENS_KEY, []),
  priceCache: readJson<TokenPriceCacheSnapshot>(TOKEN_PRICE_CACHE_KEY, {}),
  listeners: new Set<() => void>(),

  listTokens(chainId = demoChainRegistry.selectedChainId): DemoToken[] {
    return [...BUILTIN_TOKENS, ...this.customTokens]
      .filter((token) => token.chainId === chainId)
      .map((token) => {
        const cached = this.priceCache[demoTokenKey(token)];
        return cached ? { ...token, priceUsd: cached.priceUsd } : token;
      });
  },

  saveCustomToken(input: Erc20Token & Partial<Pick<DemoToken, 'logoURI' | 'priceUsd' | 'coingeckoId' | 'source'>>): DemoToken {
    assertAddress(input.address);
    if (!input.symbol.trim()) throw new Error('Token symbol is required.');
    if (!Number.isInteger(input.decimals) || input.decimals < 0 || input.decimals > 36) throw new Error('Token decimals must be between 0 and 36.');
    const chainId = input.chainId ?? demoChainRegistry.selectedChainId;
    const token: DemoToken = {
      chainId,
      address: input.address,
      symbol: input.symbol.trim(),
      decimals: input.decimals,
      name: input.name?.trim() || undefined,
      logoURI: input.logoURI?.trim() || undefined,
      priceUsd: typeof input.priceUsd === 'number' && Number.isFinite(input.priceUsd) ? input.priceUsd : undefined,
      coingeckoId: input.coingeckoId?.trim() || undefined,
      source: input.source ?? 'custom'
    };
    const existing = this.customTokens.findIndex((candidate) => demoTokenKey(candidate) === demoTokenKey(token));
    if (existing >= 0) this.customTokens.splice(existing, 1, token);
    else this.customTokens.push(token);
    writeJson(CUSTOM_TOKENS_KEY, this.customTokens);
    this.emit();
    return token;
  },

  removeCustomToken(token: DemoToken): void {
    const index = this.customTokens.findIndex((candidate) => demoTokenKey(candidate) === demoTokenKey(token));
    if (index < 0) throw new Error('Only custom tokens can be removed.');
    this.customTokens.splice(index, 1);
    writeJson(CUSTOM_TOKENS_KEY, this.customTokens);
    this.emit();
  },

  removeCustomTokensForChain(chainId: number): number {
    const remaining = this.customTokens.filter((token) => token.chainId !== chainId);
    const removedCount = this.customTokens.length - remaining.length;
    if (removedCount === 0) return 0;
    this.customTokens.splice(0, this.customTokens.length, ...remaining);
    writeJson(CUSTOM_TOKENS_KEY, this.customTokens);
    this.emit();
    return removedCount;
  },

  applyPriceCache(snapshot: TokenPriceCacheSnapshot): void {
    this.priceCache = { ...snapshot };
    writeJson(TOKEN_PRICE_CACHE_KEY, this.priceCache);
    this.emit();
  },

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  },

  emit(): void {
    for (const listener of this.listeners) listener();
  }
};

const demoTokenPriceCacheStorage: TokenPriceCacheStorage = {
  read() {
    return demoTokenRegistry.priceCache;
  },
  write(snapshot) {
    demoTokenRegistry.applyPriceCache(snapshot);
  }
};

export const demoTokenPriceAdapter = createCachedTokenPriceAdapter({
  cache: demoTokenPriceCacheStorage,
  ttlMs: 5 * 60_000,
  staleWhileErrorMs: 24 * 60 * 60_000,
  adapter: createCoingeckoSimplePriceAdapter()
});

export async function refreshDemoTokenPrices(chainId = demoChainRegistry.selectedChainId): Promise<DemoToken[]> {
  const tokens = demoTokenRegistry.listTokens(chainId);
  const prices = await demoTokenPriceAdapter(tokens);
  const now = Date.now();
  demoTokenRegistry.applyPriceCache({
    ...demoTokenRegistry.priceCache,
    ...Object.fromEntries(Object.entries(prices).map(([key, priceUsd]) => [key, { priceUsd, updatedAt: now }]))
  });
  return demoTokenRegistry.listTokens(chainId);
}

export function removeDemoChainWithTokens(chainId: number): { removedTokenCount: number } {
  if (!demoChainRegistry.customChains.some((chain) => chain.id === chainId)) {
    throw new Error('Only custom chains can be removed.');
  }
  const removedTokenCount = demoTokenRegistry.removeCustomTokensForChain(chainId);
  demoChainRegistry.removeCustomChain(chainId);
  return { removedTokenCount };
}

export const mockChainState = {
  balances: new Map<string, bigint>(),
  nonces: new Map<string, number>(),
  broadcasts: [] as Array<{ chainId: number; hash: Hex; serializedTransaction: Hex; sentAt: number }>,

  get chainId() {
    return demoChainRegistry.selectedChainId;
  },

  chainAddressKey(address: Address, chainId?: number): string {
    return `${chainId ?? this.chainId}:${addressKey(address)}`;
  },

  getBalance(address: Address, chainId?: number): bigint {
    return this.balances.get(this.chainAddressKey(address, chainId ?? this.chainId)) ?? 0n;
  },

  getNonce(address: Address, chainId?: number): number {
    return this.nonces.get(this.chainAddressKey(address, chainId ?? this.chainId)) ?? 0;
  },

  markUsed(address: Address, input?: { balance?: bigint; txCount?: number; chainId?: number }): void {
    const chainId = input?.chainId ?? this.chainId;
    const key = this.chainAddressKey(address, chainId);
    this.balances.set(key, input?.balance ?? DEFAULT_FAUCET_AMOUNT);
    this.nonces.set(key, input?.txCount ?? Math.max(1, this.nonces.get(key) ?? 0));
  },

  credit(address: Address, amount = DEFAULT_FAUCET_AMOUNT, chainId?: number): bigint {
    const activeChainId = chainId ?? this.chainId;
    const next = this.getBalance(address, activeChainId) + amount;
    this.balances.set(this.chainAddressKey(address, activeChainId), next);
    return next;
  },

  recordTransfer(address: Address, value: bigint, chainId?: number): void {
    const activeChainId = chainId ?? this.chainId;
    const key = this.chainAddressKey(address, activeChainId);
    const nextBalance = this.getBalance(address, activeChainId) > value ? this.getBalance(address, activeChainId) - value : 0n;
    this.balances.set(key, nextBalance);
    this.nonces.set(key, this.getNonce(address, activeChainId) + 1);
  },

  snapshot(address: Address, chainId?: number) {
    const activeChainId = chainId ?? this.chainId;
    return {
      balance: this.getBalance(address, activeChainId),
      transactionCount: this.getNonce(address, activeChainId)
    };
  }
};

export const mockTokenState = {
  balances: new Map<string, bigint>(),

  getBalance(token: Erc20Token, owner: Address): bigint {
    return this.balances.get(accountTokenKey(token, owner)) ?? 0n;
  },

  credit(token: Erc20Token, owner: Address, amount: bigint): bigint {
    const key = accountTokenKey(token, owner);
    const next = this.getBalance(token, owner) + amount;
    this.balances.set(key, next);
    return next;
  },

  recordTransfer(token: Erc20Token, owner: Address, amount: bigint): void {
    const key = accountTokenKey(token, owner);
    const next = this.getBalance(token, owner) > amount ? this.getBalance(token, owner) - amount : 0n;
    this.balances.set(key, next);
  }
};

function viemChainFor(chain: DemoChainConfig) {
  if (chain.id === mainnet.id) return mainnet;
  if (chain.id === bscTestnet.id) return bscTestnet;
  return undefined;
}

type DemoPublicClient = ReturnType<typeof createPublicClient>;

export type DemoReadContractInput = {
  address: Address;
  abi: readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
};

export type DemoRpcRequestInput = {
  method: string;
  params?: readonly unknown[] | Record<string, unknown>;
};

export type DemoContractReader = (
  chain: DemoChainConfig,
  input: DemoReadContractInput
) => Promise<unknown>;

export type DemoRpcRequester = (
  chain: DemoChainConfig,
  input: DemoRpcRequestInput
) => Promise<unknown>;

const demoPublicClientCache = new Map<string, DemoPublicClient>();

function publicClientCacheKey(chain: DemoChainConfig): string {
  return `${chain.id}:${chain.rpcUrl ?? 'mock'}`;
}

export function createDemoPublicClient(chain: DemoChainConfig): DemoPublicClient {
  if (!chain.rpcUrl) throw new Error('RPC URL is required for a real chain client.');
  const viemChain = viemChainFor(chain);
  return createPublicClient({
    ...(viemChain ? { chain: viemChain } : {}),
    transport: http(chain.rpcUrl, {
      timeout: 8_000,
      retryCount: 1
    })
  });
}

function demoPublicClientFor(chain: DemoChainConfig): DemoPublicClient {
  const key = publicClientCacheKey(chain);
  let client = demoPublicClientCache.get(key);
  if (!client) {
    client = createDemoPublicClient(chain);
    demoPublicClientCache.set(key, client);
  }
  return client;
}

export async function readDemoContract(
  chain: DemoChainConfig,
  input: DemoReadContractInput
): Promise<unknown> {
  return demoPublicClientFor(chain).readContract(input as never);
}

export async function requestDemoRpc(
  chain: DemoChainConfig,
  input: DemoRpcRequestInput
): Promise<unknown> {
  if (!chain.rpcUrl) throw new Error('RPC URL is required for a real chain request.');
  return demoPublicClientFor(chain).request(input as never);
}

function parseRpcChainId(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^0x[0-9a-fA-F]+$/.test(trimmed)) return Number.parseInt(trimmed, 16);
    if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  }
  throw new Error('RPC eth_chainId returned an invalid value.');
}

export async function validateDemoChainRpc(
  chain: DemoChainConfig,
  request: DemoRpcRequester = requestDemoRpc
): Promise<{ chainId: number }> {
  if (!chain.rpcUrl) return { chainId: chain.id };
  let rawChainId: unknown;
  try {
    rawChainId = await request(chain, { method: 'eth_chainId' });
  } catch (e) {
    throw new Error(`RPC validation failed: ${(e as { message?: string }).message ?? 'eth_chainId request failed.'}`);
  }
  const actualChainId = parseRpcChainId(rawChainId);
  if (actualChainId !== chain.id) {
    throw new Error(`RPC chain ID mismatch. Expected ${chain.id}, got ${actualChainId}.`);
  }
  return { chainId: actualChainId };
}

function contractString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`ERC20 ${field} is empty.`);
  return value.trim();
}

function contractDecimals(value: unknown): number {
  const decimals = typeof value === 'bigint' ? Number(value) : Number(value);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error('ERC20 decimals must be between 0 and 36.');
  }
  return decimals;
}

export async function readDemoErc20Metadata(
  input: { chainId?: number; address: Address },
  readContract: DemoContractReader = readDemoContract
): Promise<Erc20Token> {
  const chain = findDemoChain(input.chainId);
  if (!chain) throw new Error('Chain not found.');
  if (!isRealDemoChain(chain)) throw new Error('ERC20 metadata auto-detect requires a chain RPC URL.');

  const [symbolResult, decimalsResult, nameResult] = await Promise.all([
    readContract(chain, {
      address: input.address,
      abi: ERC20_METADATA_ABI,
      functionName: 'symbol'
    }),
    readContract(chain, {
      address: input.address,
      abi: ERC20_METADATA_ABI,
      functionName: 'decimals'
    }),
    readContract(chain, {
      address: input.address,
      abi: ERC20_METADATA_ABI,
      functionName: 'name'
    }).catch(() => undefined)
  ]);

  const symbol = contractString(symbolResult, 'symbol');
  const decimals = contractDecimals(decimalsResult);
  const name = typeof nameResult === 'string' && nameResult.trim() ? nameResult.trim() : undefined;

  return {
    chainId: chain.id,
    address: input.address,
    symbol,
    decimals,
    name
  };
}

export function createDemoChainClient(chain: DemoChainConfig): WalletChainClient {
  if (chain.rpcUrl) {
    const publicClient = demoPublicClientFor(chain);
    return createViemChainClient(publicClient as unknown as Parameters<typeof createViemChainClient>[0], { chainId: chain.id });
  }

  const chainId = chain.id;
  return {
    chainId,

    async getBalance({ address }) {
      return mockChainState.getBalance(address, chainId);
    },

    async getTransactionCount({ address }) {
      return mockChainState.getNonce(address, chainId);
    },

    async estimateGas(input) {
      return input.data ? 65_000n : 21_000n;
    },

    async estimateFees() {
      return {
        maxFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 100_000_000n
      };
    },

    async sendRawTransaction({ serializedTransaction }) {
      const hash = await digestHex(`${chainId}:${serializedTransaction}`);
      mockChainState.broadcasts.unshift({
        chainId,
        hash,
        serializedTransaction,
        sentAt: Date.now()
      });
      mockChainState.broadcasts.splice(5);
      return hash;
    }
  };
}

export const mockChainClient: WalletChainClient = {
  get chainId() {
    return mockChainState.chainId;
  },

  async getBalance({ address }) {
    return mockChainState.getBalance(address);
  },

  async getTransactionCount({ address }) {
    return mockChainState.getNonce(address);
  },

  async estimateGas(input) {
    return input.data ? 65_000n : 21_000n;
  },

  async estimateFees() {
    return {
      maxFeePerGas: 1_000_000_000n,
      maxPriorityFeePerGas: 100_000_000n
    };
  },

  async sendRawTransaction({ serializedTransaction }) {
    const chainId = mockChainState.chainId;
    const hash = await digestHex(`${chainId}:${serializedTransaction}`);
    mockChainState.broadcasts.unshift({
      chainId,
      hash,
      serializedTransaction,
      sentAt: Date.now()
    });
    mockChainState.broadcasts.splice(5);
    return hash;
  }
};

function demoChainToWalletConfig(chain: DemoChainConfig): WalletChainConfig {
  return {
    chainId: chain.id,
    name: chain.name,
    nativeCurrency: {
      name: chain.nativeSymbol,
      symbol: chain.nativeSymbol,
      decimals: 18
    },
    rpcUrl: chain.rpcUrl,
    client: createDemoChainClient(chain)
  };
}

export function createDemoTokenClient(readContract: DemoContractReader = readDemoContract): WalletTokenClient {
  const realTokenClients = new Map<number, WalletTokenClient>();

  return {
    async getBalance({ token, owner }) {
      const chain = findDemoChain(token.chainId);
      if (chain?.rpcUrl) {
        let tokenClient = realTokenClients.get(chain.id);
        if (!tokenClient) {
          tokenClient = createViemTokenClient({
            readContract(input) {
              return readContract(chain, input as DemoReadContractInput);
            }
          });
          realTokenClients.set(chain.id, tokenClient);
        }
        return tokenClient.getBalance({
          token: {
            ...token,
            chainId: chain.id
          },
          owner
        });
      }

      return mockTokenState.getBalance(token, owner);
    }
  };
}

export const demoTokenClient = createDemoTokenClient();

export const embeddedApproval = createLocalApprovalController();

export const embeddedService = createWalletService({
  storage: new IndexedDbStorageAdapter({ dbName: 'hd-wallet-demo-vault' }),
  autoLockMinutes: 15,
  approvalRequester: embeddedApproval,
  approvalTimeoutMs: 60_000,
  chainClient: mockChainClient,
  chainClients: demoChainRegistry.listChains().map(demoChainToWalletConfig),
  defaultChainId: demoChainRegistry.selectedChain().id,
  tokenClient: demoTokenClient,
  policyEngine: demoPolicyEngine
});

export async function registerDemoChainWithService(chain: DemoChainConfig): Promise<void> {
  if (activeMode === 'local-service') {
    if (!chain.rpcUrl) throw new Error('Local-service mode requires an RPC URL for custom chains.');
    await service.chain.addChain({
      chainId: chain.id,
      name: chain.name,
      nativeCurrency: { name: chain.nativeSymbol, symbol: chain.nativeSymbol, decimals: 18 },
      rpcUrl: chain.rpcUrl
    } as never);
    return;
  }
  await service.chain.addChain(demoChainToWalletConfig(chain));
}

export async function unregisterDemoChainWithService(chainId: number): Promise<void> {
  try {
    await service.chain.removeChain({ chainId });
  } catch (e) {
    if ((e as { code?: string }).code !== 'CHAIN_CLIENT_NOT_CONFIGURED') throw e;
  }
}

export async function selectDemoChain(chainId: number): Promise<DemoChainConfig> {
  demoChainRegistry.selectChain(chainId);
  const chain = demoChainRegistry.selectedChain();
  await registerDemoChainWithService(chain);
  await service.chain.selectChain({ chainId: chain.id });
  return chain;
}


export type DemoWalletConnectionMode = 'embedded' | 'local-service';

export type DemoWalletConnectionConfig = {
  mode: DemoWalletConnectionMode;
  localServiceUrl?: string;
  localServiceToken?: string;
};

class LocalClientApprovalBridge implements WalletApprovalController {
  private readonly client: WalletLocalClient;
  private readonly listeners = new Set<WalletApprovalListener>();
  private current: ApprovalRequest | null = null;
  private unsubscribeClient: (() => void) | null = null;

  constructor(client: WalletLocalClient) {
    this.client = client;
    this.unsubscribeClient = client.approvals.subscribe((request) => {
      this.current = request;
      this.emit();
    });
    void client.approvals.current().then((request) => {
      this.current = request;
      this.emit();
    }).catch(() => undefined);
  }

  getCurrentRequest(): ApprovalRequest | null {
    return this.current;
  }

  subscribe(listener: WalletApprovalListener): () => void {
    this.listeners.add(listener);
    listener(this.current);
    return () => {
      this.listeners.delete(listener);
    };
  }

  request(): Promise<ApprovalResult> {
    return Promise.resolve({ approved: false, reason: 'rejected' });
  }

  approve(requestId: string): boolean {
    if (!this.current || this.current.id !== requestId) return false;
    void this.client.approvals.approve(requestId);
    return true;
  }

  reject(requestId: string): boolean {
    if (!this.current || this.current.id !== requestId) return false;
    void this.client.approvals.reject(requestId);
    return true;
  }

  dispose(): void {
    this.unsubscribeClient?.();
    this.unsubscribeClient = null;
    this.current = null;
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.current);
  }
}

let activeMode: DemoWalletConnectionMode = 'embedded';
let activeService: WalletService = embeddedService;
let activeApproval: WalletApprovalController = embeddedApproval;
let activeLocalClient: WalletLocalClient | null = null;
let activeLocalApprovalBridge: LocalClientApprovalBridge | null = null;

export const service = new Proxy({} as WalletService, {
  get(_target, property, receiver) {
    return Reflect.get(activeService, property, receiver);
  }
});

export const approval = new Proxy({} as WalletApprovalController, {
  get(_target, property, receiver) {
    return Reflect.get(activeApproval, property, receiver);
  }
});

export const demoEip1193Provider = createHdWalletProvider({
  provider: service.provider,
  context: () => ({
    origin: typeof location !== 'undefined' ? location.origin : undefined,
    name: typeof document !== 'undefined' ? document.title : 'HD Wallet Demo'
  })
});

export const walletConnectController = createMemoryWalletConnectPairingController({
  defaultMetadata: {
    name: 'Example dApp',
    description: 'A demo WalletConnect dApp proposal controlled by the host app.',
    url: 'https://example-dapp.local'
  },
  defaultChains: ['eip155:1', 'eip155:97'],
  defaultMethods: ['eth_sendTransaction', 'personal_sign', 'eth_signTypedData_v4', 'wallet_switchEthereumChain'],
  defaultEvents: ['accountsChanged', 'chainChanged']
});

let disposeEip6963Announcement: (() => void) | null = null;

export function announceDemoEip6963Provider(): void {
  disposeEip6963Announcement?.();
  disposeEip6963Announcement = announceEip6963Provider({
    provider: demoEip1193Provider,
    info: {
      name: 'HD Wallet Demo',
      rdns: 'io.hd-wallet.demo'
    }
  });
}

export function currentWalletConnectionMode(): DemoWalletConnectionMode {
  return activeMode;
}

export async function rotateActiveLocalServiceToken(): Promise<string> {
  if (!activeLocalClient) throw new Error('Switch to local-service mode before rotating the token.');
  const result = await activeLocalClient.local.rotateToken();
  return result.token;
}

export function configureWalletConnection(config: DemoWalletConnectionConfig): WalletService {
  activeLocalApprovalBridge?.dispose();
  activeLocalApprovalBridge = null;
  activeLocalClient?.disconnectEvents();
  activeLocalClient = null;

  if (config.mode === 'local-service') {
    if (!config.localServiceUrl || !config.localServiceToken) {
      throw new Error('Local-service URL and token are required.');
    }
    const client = createWalletLocalClient({
      baseUrl: config.localServiceUrl,
      token: config.localServiceToken,
      autoConnectEvents: true,
      eventTransport: 'websocket'
    });
    const approvalBridge = new LocalClientApprovalBridge(client);
    activeLocalClient = client;
    activeLocalApprovalBridge = approvalBridge;
    activeService = client as unknown as WalletService;
    activeApproval = approvalBridge;
    activeMode = 'local-service';
    client.connectEvents();
    return service;
  }

  activeService = embeddedService;
  activeApproval = embeddedApproval;
  activeMode = 'embedded';
  return service;
}
