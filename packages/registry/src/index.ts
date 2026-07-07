import type { Erc20Token, WalletChainInfo } from '@hd-wallet/shared';

export type RegistryChain = WalletChainInfo & {
  nativeCurrency: NonNullable<WalletChainInfo['nativeCurrency']>;
  blockExplorerUrl?: string;
  rpcUrls?: string[];
  testnet?: boolean;
  builtin?: boolean;
  iconUrl?: string;
};

export type RegistryToken = Erc20Token & {
  logoURI?: string;
  priceUsd?: number;
  coingeckoId?: string;
  builtin?: boolean;
  source?: 'curated' | 'custom' | 'detected';
};

export type TokenPriceAdapter = (tokens: RegistryToken[]) => Promise<Record<string, number>>;

export type TokenLogoUrlOptions = {
  baseUrl?: string;
  chainSlugMap?: Record<number, string>;
};

export type StaticTokenPriceInput = Record<string, number> | Array<{
  token: Pick<RegistryToken, 'chainId' | 'address'>;
  priceUsd: number;
}>;

export type CoingeckoSimplePriceAdapterOptions = {
  idsByTokenKey?: Record<string, string>;
  idsBySymbol?: Record<string, string>;
  vsCurrency?: string;
  apiBaseUrl?: string;
  fetch?: typeof fetch;
  headers?: Record<string, string>;
};

export const ETHEREUM_CHAIN: RegistryChain = {
  chainId: 1,
  name: 'Ethereum',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  blockExplorerUrl: 'https://etherscan.io',
  rpcUrls: ['https://ethereum-rpc.publicnode.com'],
  builtin: true
};

export const BSC_TESTNET_CHAIN: RegistryChain = {
  chainId: 97,
  name: 'BSC Testnet',
  nativeCurrency: { name: 'Test BNB', symbol: 'tBNB', decimals: 18 },
  blockExplorerUrl: 'https://testnet.bscscan.com',
  rpcUrls: ['https://data-seed-prebsc-1-s1.bnbchain.org:8545'],
  testnet: true,
  builtin: true
};

export const BUILTIN_EVM_CHAINS: RegistryChain[] = [
  ETHEREUM_CHAIN,
  BSC_TESTNET_CHAIN
];

export const DEFAULT_TOKEN_LOGO_BASE_URL = 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains';

export const DEFAULT_TOKEN_LOGO_CHAIN_SLUGS: Record<number, string> = {
  1: 'ethereum',
  56: 'smartchain',
  97: 'smartchain'
};

export const COMMON_ERC20_COINGECKO_IDS: Record<string, string> = {
  USDC: 'usd-coin',
  USDT: 'tether',
  DAI: 'dai',
  WETH: 'weth',
  WBTC: 'wrapped-bitcoin'
};

function chainKey(chainId: number): string {
  return String(chainId);
}

export function tokenKey(token: Pick<RegistryToken, 'chainId' | 'address'>, fallbackChainId?: number): string {
  return `${token.chainId ?? fallbackChainId ?? 0}:${token.address.toLowerCase()}`;
}

export function createTokenLogoUrl(token: Pick<RegistryToken, 'chainId' | 'address'>, options: TokenLogoUrlOptions = {}): string | undefined {
  const chainId = token.chainId;
  if (chainId === undefined) return undefined;
  const slug = (options.chainSlugMap ?? DEFAULT_TOKEN_LOGO_CHAIN_SLUGS)[chainId];
  if (!slug) return undefined;
  const baseUrl = (options.baseUrl ?? DEFAULT_TOKEN_LOGO_BASE_URL).replace(/\/+$/, '');
  return `${baseUrl}/${slug}/assets/${token.address}/logo.png`;
}

export const ETHEREUM_MAINNET_ERC20_TOKENS: RegistryToken[] = [
  {
    chainId: 1,
    address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    symbol: 'USDC',
    decimals: 6,
    name: 'USD Coin',
    coingeckoId: COMMON_ERC20_COINGECKO_IDS.USDC,
    logoURI: createTokenLogoUrl({ chainId: 1, address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' }),
    builtin: true,
    source: 'curated'
  },
  {
    chainId: 1,
    address: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    symbol: 'USDT',
    decimals: 6,
    name: 'Tether USD',
    coingeckoId: COMMON_ERC20_COINGECKO_IDS.USDT,
    logoURI: createTokenLogoUrl({ chainId: 1, address: '0xdAC17F958D2ee523a2206206994597C13D831ec7' }),
    builtin: true,
    source: 'curated'
  },
  {
    chainId: 1,
    address: '0x6B175474E89094C44Da98b954EedeAC495271d0F',
    symbol: 'DAI',
    decimals: 18,
    name: 'Dai Stablecoin',
    coingeckoId: COMMON_ERC20_COINGECKO_IDS.DAI,
    logoURI: createTokenLogoUrl({ chainId: 1, address: '0x6B175474E89094C44Da98b954EedeAC495271d0F' }),
    builtin: true,
    source: 'curated'
  },
  {
    chainId: 1,
    address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    symbol: 'WETH',
    decimals: 18,
    name: 'Wrapped Ether',
    coingeckoId: COMMON_ERC20_COINGECKO_IDS.WETH,
    logoURI: createTokenLogoUrl({ chainId: 1, address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' }),
    builtin: true,
    source: 'curated'
  },
  {
    chainId: 1,
    address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599',
    symbol: 'WBTC',
    decimals: 8,
    name: 'Wrapped BTC',
    coingeckoId: COMMON_ERC20_COINGECKO_IDS.WBTC,
    logoURI: createTokenLogoUrl({ chainId: 1, address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599' }),
    builtin: true,
    source: 'curated'
  }
];


export const BSC_TESTNET_ERC20_TOKENS: RegistryToken[] = [
  {
    chainId: 97,
    address: '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd',
    symbol: 'USDT',
    decimals: 18,
    name: 'Tether USD (BSC Testnet)',
    logoURI: createTokenLogoUrl({ chainId: 97, address: '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd' }),
    builtin: true,
    source: 'curated'
  }
];

export const BUILTIN_ERC20_TOKENS: RegistryToken[] = [
  ...ETHEREUM_MAINNET_ERC20_TOKENS,
  ...BSC_TESTNET_ERC20_TOKENS
];

export function mergeRegistryChains(input: {
  builtins?: RegistryChain[];
  custom?: RegistryChain[];
}): RegistryChain[] {
  const merged = new Map<string, RegistryChain>();
  for (const chain of input.builtins ?? BUILTIN_EVM_CHAINS) merged.set(chainKey(chain.chainId), { ...chain, builtin: true });
  for (const chain of input.custom ?? []) merged.set(chainKey(chain.chainId), { ...chain, builtin: false });
  return Array.from(merged.values()).sort((a, b) => Number(Boolean(b.builtin)) - Number(Boolean(a.builtin)) || a.chainId - b.chainId);
}

export function mergeRegistryTokens(input: {
  builtins?: RegistryToken[];
  custom?: RegistryToken[];
  chainId?: number;
}): RegistryToken[] {
  const merged = new Map<string, RegistryToken>();
  for (const token of input.builtins ?? BUILTIN_ERC20_TOKENS) {
    merged.set(tokenKey(token, input.chainId), { ...token, builtin: true, source: token.source ?? 'curated' });
  }
  for (const token of input.custom ?? []) {
    merged.set(tokenKey(token, input.chainId), { ...token, builtin: false, source: token.source ?? 'custom' });
  }
  return Array.from(merged.values()).filter((token) => input.chainId === undefined || token.chainId === input.chainId);
}

export async function applyTokenPrices(tokens: RegistryToken[], adapter: TokenPriceAdapter): Promise<RegistryToken[]> {
  const prices = await adapter(tokens);
  return tokens.map((token) => ({
    ...token,
    priceUsd: prices[tokenKey(token)] ?? token.priceUsd
  }));
}

export function createStaticTokenPriceAdapter(input: StaticTokenPriceInput): TokenPriceAdapter {
  const prices = Array.isArray(input)
    ? Object.fromEntries(input.map((entry) => [tokenKey(entry.token), entry.priceUsd]))
    : { ...input };
  return async (tokens) => Object.fromEntries(
    tokens
      .map((token) => [tokenKey(token), prices[tokenKey(token)]] as const)
      .filter((entry): entry is readonly [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]))
  );
}

export function createCoingeckoSimplePriceAdapter(options: CoingeckoSimplePriceAdapterOptions = {}): TokenPriceAdapter {
  return async (tokens) => {
    const fetchImpl = options.fetch ?? globalThis.fetch;
    if (!fetchImpl) throw new Error('fetch is required for CoinGecko price adapter.');
    const vsCurrency = options.vsCurrency ?? 'usd';
    const tokenIds = new Map<string, string>();
    for (const token of tokens) {
      const id = token.coingeckoId
        ?? options.idsByTokenKey?.[tokenKey(token)]
        ?? options.idsBySymbol?.[token.symbol.toUpperCase()]
        ?? COMMON_ERC20_COINGECKO_IDS[token.symbol.toUpperCase()];
      if (id) tokenIds.set(tokenKey(token), id);
    }
    const ids = Array.from(new Set(tokenIds.values()));
    if (!ids.length) return {};

    const apiBaseUrl = (options.apiBaseUrl ?? 'https://api.coingecko.com/api/v3').replace(/\/+$/, '');
    const url = `${apiBaseUrl}/simple/price?ids=${encodeURIComponent(ids.join(','))}&vs_currencies=${encodeURIComponent(vsCurrency)}`;
    const response = await fetchImpl(url, {
      headers: options.headers
    });
    if (!response.ok) throw new Error(`CoinGecko price request failed with HTTP ${response.status}.`);
    const payload = await response.json() as Record<string, Record<string, unknown>>;
    const prices: Record<string, number> = {};
    for (const [key, id] of tokenIds.entries()) {
      const price = payload[id]?.[vsCurrency];
      if (typeof price === 'number' && Number.isFinite(price)) prices[key] = price;
    }
    return prices;
  };
}

export type TokenPriceCacheEntry = {
  priceUsd: number;
  updatedAt: number;
};

export type TokenPriceCacheSnapshot = Record<string, TokenPriceCacheEntry>;

export type TokenPriceCacheStorage = {
  read(): Promise<TokenPriceCacheSnapshot | null> | TokenPriceCacheSnapshot | null;
  write(snapshot: TokenPriceCacheSnapshot): Promise<void> | void;
};

export type CachedTokenPriceAdapterOptions = {
  adapter: TokenPriceAdapter;
  cache?: TokenPriceCacheStorage;
  ttlMs?: number;
  staleWhileErrorMs?: number;
  now?: () => number;
  onError?: (error: unknown) => void;
};

export type TokenPriceAutoRefreshController = {
  start(): void;
  stop(): void;
  refresh(): Promise<RegistryToken[]>;
};

export type TokenPriceAutoRefreshOptions = {
  tokens: () => RegistryToken[];
  adapter: TokenPriceAdapter;
  onUpdate: (tokens: RegistryToken[]) => void;
  onError?: (error: unknown) => void;
  intervalMs?: number;
  immediate?: boolean;
  setInterval?: typeof setInterval;
  clearInterval?: typeof clearInterval;
};

export function createMemoryTokenPriceCache(initial: TokenPriceCacheSnapshot = {}): TokenPriceCacheStorage & {
  snapshot(): TokenPriceCacheSnapshot;
} {
  let snapshot = { ...initial };
  return {
    read() {
      return { ...snapshot };
    },
    write(next) {
      snapshot = { ...next };
    },
    snapshot() {
      return { ...snapshot };
    }
  };
}

async function readTokenPriceCache(cache: TokenPriceCacheStorage | undefined): Promise<TokenPriceCacheSnapshot> {
  if (!cache) return {};
  return { ...(await cache.read() ?? {}) };
}

async function writeTokenPriceCache(cache: TokenPriceCacheStorage | undefined, snapshot: TokenPriceCacheSnapshot): Promise<void> {
  if (!cache) return;
  await cache.write(snapshot);
}

export function createCachedTokenPriceAdapter(options: CachedTokenPriceAdapterOptions): TokenPriceAdapter {
  const ttlMs = options.ttlMs ?? 5 * 60_000;
  const staleWhileErrorMs = options.staleWhileErrorMs ?? 24 * 60 * 60_000;
  const now = options.now ?? (() => Date.now());

  return async (tokens) => {
    const currentTime = now();
    const cache = await readTokenPriceCache(options.cache);
    const fresh: Record<string, number> = {};
    const toRefresh: RegistryToken[] = [];

    for (const token of tokens) {
      const key = tokenKey(token);
      const entry = cache[key];
      if (entry && currentTime - entry.updatedAt <= ttlMs) fresh[key] = entry.priceUsd;
      else toRefresh.push(token);
    }

    if (!toRefresh.length) return fresh;

    try {
      const refreshed = await options.adapter(toRefresh);
      const nextCache = { ...cache };
      for (const [key, priceUsd] of Object.entries(refreshed)) {
        if (typeof priceUsd === 'number' && Number.isFinite(priceUsd)) {
          fresh[key] = priceUsd;
          nextCache[key] = { priceUsd, updatedAt: currentTime };
        }
      }
      await writeTokenPriceCache(options.cache, nextCache);
      return fresh;
    } catch (error) {
      options.onError?.(error);
      for (const token of toRefresh) {
        const key = tokenKey(token);
        const entry = cache[key];
        if (entry && currentTime - entry.updatedAt <= staleWhileErrorMs) fresh[key] = entry.priceUsd;
      }
      return fresh;
    }
  };
}

export function createTokenPriceAutoRefresh(options: TokenPriceAutoRefreshOptions): TokenPriceAutoRefreshController {
  const intervalImpl = options.setInterval ?? setInterval;
  const clearIntervalImpl = options.clearInterval ?? clearInterval;
  let timer: ReturnType<typeof setInterval> | null = null;

  async function refresh(): Promise<RegistryToken[]> {
    const priced = await applyTokenPrices(options.tokens(), options.adapter);
    options.onUpdate(priced);
    return priced;
  }

  return {
    start() {
      if (timer) return;
      if (options.immediate !== false) {
        void refresh().catch((error) => options.onError?.(error));
      }
      timer = intervalImpl(() => {
        void refresh().catch((error) => options.onError?.(error));
      }, options.intervalMs ?? 5 * 60_000);
    },
    stop() {
      if (!timer) return;
      clearIntervalImpl(timer);
      timer = null;
    },
    refresh
  };
}
