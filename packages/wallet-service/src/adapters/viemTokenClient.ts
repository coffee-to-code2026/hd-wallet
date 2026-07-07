import type { Erc20Token, WalletTokenClient } from '@hd-wallet/shared';

const ERC20_BALANCE_OF_ABI = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }]
  }
] as const;

export type ViemTokenClientLike = {
  readContract(input: {
    address: `0x${string}`;
    abi: typeof ERC20_BALANCE_OF_ABI;
    functionName: 'balanceOf';
    args: [`0x${string}`];
  }): Promise<unknown>;
};

export function createViemTokenClient(publicClient: ViemTokenClientLike): WalletTokenClient {
  return {
    async getBalance(input: { token: Erc20Token; owner: `0x${string}` }) {
      const result = await publicClient.readContract({
        address: input.token.address,
        abi: ERC20_BALANCE_OF_ABI,
        functionName: 'balanceOf',
        args: [input.owner]
      });
      return BigInt(result as bigint | number | string);
    }
  };
}

