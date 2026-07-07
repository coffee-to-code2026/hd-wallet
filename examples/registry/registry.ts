import {
  applyTokenPrices,
  createCoingeckoSimplePriceAdapter,
  mergeRegistryChains,
  mergeRegistryTokens
} from '@hd-wallet/registry';

const customChains = JSON.parse(localStorage.getItem('custom-chains') ?? '[]');
const customTokens = JSON.parse(localStorage.getItem('custom-tokens') ?? '[]');

export const chains = mergeRegistryChains({ custom: customChains });
export const tokensForSelectedChain = (chainId: number) => mergeRegistryTokens({
  chainId,
  custom: customTokens
});

export const pricedTokensForSelectedChain = async (chainId: number) => applyTokenPrices(
  tokensForSelectedChain(chainId),
  createCoingeckoSimplePriceAdapter()
);
