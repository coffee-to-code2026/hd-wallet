# Chain and Token Registry

`@hd-wallet/registry` productizes chain/token metadata without moving that metadata into the encrypted vault.

## Built-ins

```ts
import {
  BUILTIN_EVM_CHAINS,
  BUILTIN_ERC20_TOKENS,
  ETHEREUM_CHAIN,
  BSC_TESTNET_CHAIN
} from '@hd-wallet/registry';
```

Initial built-in scope:

- Ethereum mainnet
- BSC Testnet

Common ERC20 defaults currently ship on Ethereum mainnet only:

- USDC
- USDT
- DAI
- WETH
- WBTC

BSC Testnet currently ships one starter test token:

- USDT: `0x337610d27c682E347C9cD60BD4b3b107C9d34dDd`

The list is intentionally small. Remaining testnet assets should still be added through host/user custom token CRUD.

## Merge host custom chains

```ts
import { mergeRegistryChains } from '@hd-wallet/registry';

const chains = mergeRegistryChains({
  custom: readHostCustomChains()
});
```

The host still owns custom chain CRUD:

- create
- read/list
- update
- delete
- selected chain persistence
- RPC validation before saving

For RPC-backed custom chains, validate `eth_chainId` against the entered Chain ID before persisting. The demo and local-service daemon both do this before adding a chain to runtime config.

## Merge host custom tokens

```ts
import { mergeRegistryTokens } from '@hd-wallet/registry';

const tokens = mergeRegistryTokens({
  chainId: selectedChainId,
  custom: readHostCustomTokens()
});
```

Token metadata remains host-owned:

- contract address
- symbol
- decimals
- name
- logo URI
- optional price

For RPC-backed chains, token import can read ERC20 `symbol()`, `decimals()`, and `name()` from the contract after the user enters a complete address, then save the detected public metadata in host storage. Mock/offline chains should keep manual token metadata entry.

## Optional price adapter

```ts
import { applyTokenPrices, createCoingeckoSimplePriceAdapter } from '@hd-wallet/registry';

const priced = await applyTokenPrices(
  tokens,
  createCoingeckoSimplePriceAdapter()
);
```

For deterministic tests or offline demos:

```ts
import { createStaticTokenPriceAdapter, tokenKey } from '@hd-wallet/registry';

const adapter = createStaticTokenPriceAdapter({
  [tokenKey(usdc)]: 1
});
```

For product usage, wrap a live adapter with cache and fallback:

```ts
import {
  createCachedTokenPriceAdapter,
  createMemoryTokenPriceCache,
  createTokenPriceAutoRefresh
} from '@hd-wallet/registry';

const priceCache = createMemoryTokenPriceCache();
const priceAdapter = createCachedTokenPriceAdapter({
  adapter: createCoingeckoSimplePriceAdapter(),
  cache: priceCache,
  ttlMs: 5 * 60_000,
  staleWhileErrorMs: 24 * 60 * 60_000
});

const controller = createTokenPriceAutoRefresh({
  tokens: () => visibleTokens,
  adapter: priceAdapter,
  onUpdate: (tokens) => render(tokens),
  onError: (error) => showQuietPriceError(error)
});

controller.start();
```

The demo persists the cache in host `localStorage`, refreshes quietly on an interval, keeps stale prices when a live request fails, and also exposes a manual refresh action.

## Token logo CDN helper

```ts
import { createTokenLogoUrl } from '@hd-wallet/registry';

const logoURI = createTokenLogoUrl(usdc);
```

The default helper builds TrustWallet-assets-compatible URLs and can be overridden with a host CDN base URL and chain slug map.

UI fallback rule: if `logoURI` is missing or the image fails to load, render a neutral initials badge. Do not block token display on logo availability.

## Vault boundary

Do not persist chain/token registry data in the encrypted wallet vault. The vault remains focused on:

- recovery phrase / passphrase
- imported encrypted private keys
- account profile data
- selected account
- encrypted activity summaries
