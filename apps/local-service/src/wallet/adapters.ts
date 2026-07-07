import { createPublicClient, http, type PublicClient } from 'viem';
import type { Erc20Token, WalletChainConfig, WalletChainInfo, WalletTokenClient } from '@hd-wallet/shared';
import { WalletError } from '@hd-wallet/shared';
import { createViemChainClient } from '@hd-wallet/wallet-service';

export type LocalRpcChainConfig = WalletChainInfo & {
  rpcUrl: string;
};

function assertRpcChain(input: WalletChainInfo): asserts input is LocalRpcChainConfig {
  if (!input.rpcUrl) throw new WalletError('BAD_REQUEST', 'rpcUrl is required for daemon chain clients');
}

function createRpcPublicClient(chain: LocalRpcChainConfig): PublicClient {
  return createPublicClient({
    transport: http(chain.rpcUrl, {
      timeout: 8_000,
      retryCount: 1
    }),
    chain: {
      id: chain.chainId,
      name: chain.name ?? `Chain ${chain.chainId}`,
      nativeCurrency: chain.nativeCurrency ?? { name: 'Ether', symbol: 'ETH', decimals: 18 },
      rpcUrls: {
        default: { http: [chain.rpcUrl] }
      }
    }
  });
}

export type LocalViemAdapters = {
  chainClients: WalletChainConfig[];
  chainClientFactory(chain: WalletChainInfo): Promise<WalletChainConfig['client']>;
  tokenClient: WalletTokenClient;
  createChainConfig(input: WalletChainInfo): WalletChainConfig;
  validateChainRpc(input: WalletChainInfo): Promise<{ chainId: number }>;
};

function parseRpcChainId(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^0x[0-9a-fA-F]+$/.test(trimmed)) return Number.parseInt(trimmed, 16);
    if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  }
  throw new WalletError('BAD_REQUEST', 'RPC eth_chainId returned an invalid value');
}

export function createLocalViemAdapters(initialChains: WalletChainInfo[] = []): LocalViemAdapters {
  const publicClients = new Map<number, PublicClient>();
  const publicClientRpcUrls = new Map<number, string>();

  function ensurePublicClient(input: WalletChainInfo): PublicClient {
    assertRpcChain(input);
    const existing = publicClients.get(input.chainId);
    if (existing && publicClientRpcUrls.get(input.chainId) === input.rpcUrl) return existing;
    const client = createRpcPublicClient(input);
    publicClients.set(input.chainId, client);
    publicClientRpcUrls.set(input.chainId, input.rpcUrl);
    return client;
  }

  function createChainConfig(input: WalletChainInfo): WalletChainConfig {
    assertRpcChain(input);
    const publicClient = ensurePublicClient(input);
    return {
      ...input,
      client: createViemChainClient(publicClient as never, { chainId: input.chainId })
    };
  }

  async function validateChainRpc(input: WalletChainInfo): Promise<{ chainId: number }> {
    assertRpcChain(input);
    let rawChainId: unknown;
    try {
      rawChainId = await ensurePublicClient(input).request({ method: 'eth_chainId' });
    } catch (error) {
      throw new WalletError(
        'BAD_REQUEST',
        `RPC validation failed: ${(error as { message?: string }).message ?? 'eth_chainId request failed'}`,
        { cause: error }
      );
    }
    const actualChainId = parseRpcChainId(rawChainId);
    if (actualChainId !== input.chainId) {
      throw new WalletError('BAD_REQUEST', `RPC chain ID mismatch. Expected ${input.chainId}, got ${actualChainId}.`);
    }
    return { chainId: actualChainId };
  }

  const chainClients = initialChains.map(createChainConfig);

  return {
    chainClients,

    async chainClientFactory(chain) {
      return createChainConfig(chain).client;
    },

    tokenClient: {
      async getBalance(input: { token: Erc20Token; owner: `0x${string}` }) {
        if (input.token.chainId === undefined) {
          throw new WalletError('BAD_REQUEST', 'token.chainId is required for daemon token balance');
        }
        const publicClient = publicClients.get(input.token.chainId);
        if (!publicClient) {
          throw new WalletError('CHAIN_CLIENT_NOT_CONFIGURED', `Chain ${input.token.chainId} is not configured`);
        }
        const balance = await publicClient.readContract({
          address: input.token.address,
          abi: [
            {
              type: 'function',
              name: 'balanceOf',
              stateMutability: 'view',
              inputs: [{ name: 'account', type: 'address' }],
              outputs: [{ name: '', type: 'uint256' }]
            }
          ],
          functionName: 'balanceOf',
          args: [input.owner]
        });
        return BigInt(balance as bigint | number | string);
      }
    },

    createChainConfig,
    validateChainRpc
  };
}
