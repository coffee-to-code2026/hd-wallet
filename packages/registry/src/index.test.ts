import { describe, expect, it, vi } from 'vitest';
import {
  BSC_TESTNET_CHAIN,
  BSC_TESTNET_ERC20_TOKENS,
  BUILTIN_ERC20_TOKENS,
  BUILTIN_EVM_CHAINS,
  ETHEREUM_MAINNET_ERC20_TOKENS,
  ETHEREUM_CHAIN,
  applyTokenPrices,
  createCoingeckoSimplePriceAdapter,
  createCachedTokenPriceAdapter,
  createMemoryTokenPriceCache,
  createStaticTokenPriceAdapter,
  createTokenPriceAutoRefresh,
  createTokenLogoUrl,
  mergeRegistryChains,
  mergeRegistryTokens,
  tokenKey
} from './index';

describe('@hd-wallet/registry', () => {
  it('ships Ethereum and BSC Testnet as built-in EVM chains', () => {
    expect(BUILTIN_EVM_CHAINS.map((chain) => chain.chainId)).toEqual([ETHEREUM_CHAIN.chainId, BSC_TESTNET_CHAIN.chainId]);
    expect(BSC_TESTNET_CHAIN.testnet).toBe(true);
  });

  it('merges custom chains without mutating the encrypted wallet boundary', () => {
    const merged = mergeRegistryChains({
      custom: [{
        chainId: 8453,
        name: 'Base',
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        blockExplorerUrl: 'https://basescan.org'
      }]
    });
    expect(merged.map((chain) => chain.chainId)).toEqual([1, 97, 8453]);
    expect(merged.find((chain) => chain.chainId === 8453)?.builtin).toBe(false);
  });

  it('ships curated common mainnet ERC20 metadata with logo and price-source ids', () => {
    expect(ETHEREUM_MAINNET_ERC20_TOKENS.map((token) => token.symbol)).toEqual(['USDC', 'USDT', 'DAI', 'WETH', 'WBTC']);
    expect(ETHEREUM_MAINNET_ERC20_TOKENS.every((token) => token.chainId === 1 && token.logoURI && token.coingeckoId)).toBe(true);
    expect(BSC_TESTNET_ERC20_TOKENS).toEqual([
      expect.objectContaining({
        chainId: 97,
        symbol: 'USDT',
        address: '0x337610d27c682E347C9cD60BD4b3b107C9d34dDd'
      })
    ]);
    expect(mergeRegistryTokens({ chainId: 97 })).toHaveLength(1);
  });

  it('merges token metadata and applies optional price adapters', async () => {
    const token = {
      chainId: 1,
      address: '0x0000000000000000000000000000000000000abc' as const,
      symbol: 'MOCK',
      decimals: 18
    };
    const merged = mergeRegistryTokens({ builtins: [], custom: [token], chainId: 1 });
    expect(merged).toEqual([{ ...token, builtin: false, source: 'custom' }]);

    await expect(applyTokenPrices(merged, createStaticTokenPriceAdapter({ [tokenKey(token)]: 1.23 }))).resolves.toEqual([
      { ...token, builtin: false, source: 'custom', priceUsd: 1.23 }
    ]);
  });

  it('builds TrustWallet-compatible token logo URLs and allows host overrides', () => {
    const token = BUILTIN_ERC20_TOKENS[0];
    expect(createTokenLogoUrl(token)).toBe(`${token.logoURI}`);
    expect(createTokenLogoUrl(token, {
      baseUrl: 'https://cdn.example/assets/',
      chainSlugMap: { 1: 'eth' }
    })).toBe(`https://cdn.example/assets/eth/assets/${token.address}/logo.png`);
  });

  it('creates a CoinGecko simple price adapter without binding fetch globally in tests', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => ({
        'usd-coin': { usd: 1 },
        weth: { usd: 2500 }
      }),
      url
    })) as unknown as typeof fetch;
    const tokens = BUILTIN_ERC20_TOKENS.filter((token) => token.symbol === 'USDC' || token.symbol === 'WETH');
    const adapter = createCoingeckoSimplePriceAdapter({ fetch: fetchMock });

    await expect(adapter(tokens)).resolves.toEqual({
      [tokenKey(tokens[0])]: 1,
      [tokenKey(tokens[1])]: 2500
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/simple/price?ids=usd-coin%2Cweth&vs_currencies=usd'),
      { headers: undefined }
    );
  });

  it('caches token prices and falls back to stale cache when refresh fails', async () => {
    const token = BUILTIN_ERC20_TOKENS[0];
    const key = tokenKey(token);
    let now = 1_000;
    let calls = 0;
    const cache = createMemoryTokenPriceCache();
    const adapter = createCachedTokenPriceAdapter({
      cache,
      now: () => now,
      ttlMs: 100,
      staleWhileErrorMs: 1_000,
      adapter: async () => {
        calls += 1;
        if (calls === 1) return { [key]: 1 };
        throw new Error('price api down');
      }
    });

    await expect(adapter([token])).resolves.toEqual({ [key]: 1 });
    now = 1_050;
    await expect(adapter([token])).resolves.toEqual({ [key]: 1 });
    expect(calls).toBe(1);

    now = 1_250;
    await expect(adapter([token])).resolves.toEqual({ [key]: 1 });
    expect(calls).toBe(2);
  });

  it('supports token price auto refresh controller lifecycle', async () => {
    const token = BUILTIN_ERC20_TOKENS[0];
    const updates: unknown[] = [];
    const intervalRef: { handler?: () => void } = {};
    const controller = createTokenPriceAutoRefresh({
      tokens: () => [token],
      adapter: async () => ({ [tokenKey(token)]: 1.01 }),
      onUpdate: (tokens) => updates.push(tokens),
      immediate: false,
      setInterval: ((handler: () => void) => {
        intervalRef.handler = handler;
        return 1 as never;
      }) as never,
      clearInterval: vi.fn() as never
    });

    controller.start();
    intervalRef.handler?.();
    await vi.waitFor(() => {
      expect(updates).toEqual([[{ ...token, priceUsd: 1.01 }]]);
    });
    controller.stop();
  });
});
