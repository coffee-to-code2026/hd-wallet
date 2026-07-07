import { describe, expect, it } from 'vitest';
import { createViemChainClient } from './viemChainClient';

const ADDRESS = '0x00000000000000000000000000000000000000aa' as const;
const HASH = '0x1111111111111111111111111111111111111111111111111111111111111111' as const;

describe('createViemChainClient', () => {
  it('adapts viem public client methods to WalletChainClient', async () => {
    const calls: Array<{ op: string; input?: unknown }> = [];
    const chainClient = createViemChainClient({
      chain: { id: 1 },
      getBalance: async (input) => {
        calls.push({ op: 'getBalance', input });
        return 12n;
      },
      getTransactionCount: async (input) => {
        calls.push({ op: 'getTransactionCount', input });
        return 3;
      },
      estimateGas: async (input) => {
        calls.push({ op: 'estimateGas', input });
        return 21_000n;
      },
      estimateFeesPerGas: async () => {
        calls.push({ op: 'estimateFeesPerGas' });
        return { maxFeePerGas: 4n, maxPriorityFeePerGas: 2n };
      },
      sendRawTransaction: async (input) => {
        calls.push({ op: 'sendRawTransaction', input });
        return HASH;
      },
      request: async (input) => {
        calls.push({ op: 'request', input });
        return '0x10';
      }
    });

    await expect(chainClient.getBalance({ address: ADDRESS })).resolves.toBe(12n);
    await expect(chainClient.getTransactionCount({ address: ADDRESS })).resolves.toBe(3);
    await expect(chainClient.estimateGas({ account: ADDRESS, to: ADDRESS, value: 1n })).resolves.toBe(21_000n);
    await expect(chainClient.estimateFees()).resolves.toEqual({ maxFeePerGas: 4n, maxPriorityFeePerGas: 2n });
    await expect(chainClient.sendRawTransaction({ serializedTransaction: HASH })).resolves.toBe(HASH);
    await expect(chainClient.request?.({ method: 'eth_blockNumber', params: [] })).resolves.toBe('0x10');
    expect(chainClient.chainId).toBe(1);
    expect(calls.map((call) => call.op)).toEqual([
      'getBalance',
      'getTransactionCount',
      'estimateGas',
      'estimateFeesPerGas',
      'sendRawTransaction',
      'request'
    ]);
  });

  it('supports explicit chain id and legacy gas price fallback', async () => {
    const chainClient = createViemChainClient(
      {
        getBalance: async () => 0n,
        getTransactionCount: async () => 0,
        estimateGas: async () => 21_000n,
        getGasPrice: async () => 9n,
        sendRawTransaction: async () => HASH
      },
      { chainId: 31_337 }
    );

    await expect(chainClient.estimateFees()).resolves.toEqual({ gasPrice: 9n });
    expect(chainClient.chainId).toBe(31_337);
  });
});
