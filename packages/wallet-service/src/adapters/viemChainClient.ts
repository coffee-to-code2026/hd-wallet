import type { Hex } from 'viem';
import type { WalletChainClient } from '@hd-wallet/shared';

export type ViemChainClientLike = {
  chain?: { id?: number };
  getBalance(input: { address: `0x${string}` }): Promise<bigint>;
  getTransactionCount(input: { address: `0x${string}` }): Promise<number>;
  estimateGas(input: { account: `0x${string}`; to: `0x${string}`; value: bigint; data?: Hex }): Promise<bigint>;
  estimateFeesPerGas?(): Promise<{
    gasPrice?: bigint;
    maxFeePerGas?: bigint;
    maxPriorityFeePerGas?: bigint;
  }>;
  getGasPrice?(): Promise<bigint>;
  sendRawTransaction(input: { serializedTransaction: Hex }): Promise<Hex>;
  request?(input: { method: string; params?: unknown[] | Record<string, unknown> }): Promise<unknown>;
};

export type CreateViemChainClientOptions = {
  chainId?: number;
};

export function createViemChainClient(
  publicClient: ViemChainClientLike,
  options: CreateViemChainClientOptions = {}
): WalletChainClient {
  return {
    chainId: options.chainId ?? publicClient.chain?.id,

    getBalance(input) {
      return publicClient.getBalance(input);
    },

    getTransactionCount(input) {
      return publicClient.getTransactionCount(input);
    },

    estimateGas(input) {
      return publicClient.estimateGas(input);
    },

    async estimateFees() {
      if (publicClient.estimateFeesPerGas) {
        const fees = await publicClient.estimateFeesPerGas();
        if (fees.gasPrice !== undefined) {
          return { gasPrice: fees.gasPrice };
        }
        return {
          maxFeePerGas: fees.maxFeePerGas,
          maxPriorityFeePerGas: fees.maxPriorityFeePerGas
        };
      }

      if (publicClient.getGasPrice) {
        return { gasPrice: await publicClient.getGasPrice() };
      }

      return {};
    },

    sendRawTransaction(input) {
      return publicClient.sendRawTransaction(input);
    },

    ...(publicClient.request
      ? {
          request(input) {
            return publicClient.request!(input);
          }
        } satisfies Pick<WalletChainClient, 'request'>
      : {})
  };
}
