import { describe, expect, it } from 'vitest';
import { createViemTokenClient } from './viemTokenClient';

const TOKEN = {
  chainId: 97,
  address: '0x0000000000000000000000000000000000000b0b',
  symbol: 'MOCK',
  decimals: 18,
  name: 'Mock Token'
} as const;
const OWNER = '0x00000000000000000000000000000000000000aa' as const;

describe('createViemTokenClient', () => {
  it('reads ERC20 balanceOf through a viem-like public client', async () => {
    const calls: unknown[] = [];
    const tokenClient = createViemTokenClient({
      readContract: async (input) => {
        calls.push(input);
        return 123n;
      }
    });

    await expect(tokenClient.getBalance({ token: TOKEN, owner: OWNER })).resolves.toBe(123n);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      address: TOKEN.address,
      functionName: 'balanceOf',
      args: [OWNER]
    });
  });
});

