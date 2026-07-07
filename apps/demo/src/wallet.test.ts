import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { indexedDB } from 'fake-indexeddb';
import type { DemoReadContractInput } from './wallet';

type DemoWalletModule = typeof import('./wallet');

const OWNER = '0x00000000000000000000000000000000000000aa' as const;
const TOKEN_ADDRESS = '0x0000000000000000000000000000000000000b0b' as const;

let wallet: DemoWalletModule;

beforeAll(async () => {
  Object.defineProperty(globalThis, 'indexedDB', {
    value: indexedDB,
    configurable: true
  });
  wallet = await import('./wallet');
});

beforeEach(() => {
  wallet.demoChainRegistry.customChains.splice(0);
  wallet.demoChainRegistry.selectedChainId = wallet.BUILTIN_CHAINS[1].id;
  wallet.demoTokenRegistry.customTokens.splice(0);
  wallet.mockTokenState.balances.clear();
});

describe('createDemoTokenClient', () => {
  it('validates custom chain RPC eth_chainId when an RPC URL is configured', async () => {
    const calls: string[] = [];

    await expect(wallet.validateDemoChainRpc(
      {
        id: 97,
        name: 'BSC Testnet Mirror',
        nativeSymbol: 'tBNB',
        rpcUrl: 'https://example.invalid'
      },
      async (_chain, input) => {
        calls.push(input.method);
        return '0x61';
      }
    )).resolves.toEqual({ chainId: 97 });

    expect(calls).toEqual(['eth_chainId']);
  });

  it('rejects custom chain RPC when eth_chainId does not match the configured chain ID', async () => {
    await expect(wallet.validateDemoChainRpc(
      {
        id: 97,
        name: 'Wrong RPC',
        nativeSymbol: 'tBNB',
        rpcUrl: 'https://example.invalid'
      },
      async () => '0x1'
    )).rejects.toThrow('Expected 97, got 1');
  });

  it('builds transaction explorer URLs from chain explorer config', () => {
    expect(wallet.demoTransactionExplorerUrl({
      id: 97,
      name: 'BSC Testnet',
      nativeSymbol: 'tBNB',
      blockExplorerUrl: 'https://testnet.bscscan.com/'
    }, '0xabc')).toBe('https://testnet.bscscan.com/tx/0xabc');

    expect(wallet.demoTransactionExplorerUrl({
      id: 31_337,
      name: 'Mock',
      nativeSymbol: 'MOCK'
    }, '0xabc')).toBeNull();
  });

  it('removes custom tokens for a custom chain when that chain is removed', () => {
    const removedChainId = 31_337;
    const keptChainId = 31_338;
    wallet.demoChainRegistry.saveCustomChain({
      id: removedChainId,
      name: 'Removed Chain',
      nativeSymbol: 'OLD'
    });
    wallet.demoChainRegistry.saveCustomChain({
      id: keptChainId,
      name: 'Kept Chain',
      nativeSymbol: 'KEEP'
    });
    wallet.demoChainRegistry.selectedChainId = removedChainId;
    wallet.demoTokenRegistry.saveCustomToken({
      chainId: removedChainId,
      address: TOKEN_ADDRESS,
      symbol: 'OLD',
      decimals: 18
    });
    wallet.demoTokenRegistry.saveCustomToken({
      chainId: keptChainId,
      address: TOKEN_ADDRESS,
      symbol: 'KEEP',
      decimals: 18
    });

    expect(wallet.removeDemoChainWithTokens(removedChainId)).toEqual({ removedTokenCount: 1 });
    expect(wallet.demoChainRegistry.selectedChainId).toBe(wallet.BUILTIN_CHAINS[1].id);
    expect(wallet.demoTokenRegistry.listTokens(removedChainId)).toEqual([]);
    expect(wallet.demoTokenRegistry.listTokens(keptChainId)).toHaveLength(1);
  });

  it('classifies token source by whether its chain has an RPC URL', () => {
    const mockChainId = 31_336;
    wallet.demoChainRegistry.saveCustomChain({
      id: mockChainId,
      name: 'Offline Mock Chain',
      nativeSymbol: 'MOCK'
    });

    expect(wallet.isRealDemoToken({
      chainId: 97,
      address: TOKEN_ADDRESS,
      symbol: 'TST',
      decimals: 18
    })).toBe(true);
    expect(wallet.isRealDemoToken({
      chainId: mockChainId,
      address: TOKEN_ADDRESS,
      symbol: 'MOCK',
      decimals: 18
    })).toBe(false);
  });

  it('routes real-chain token balances through ERC20 balanceOf readContract', async () => {
    const calls: Array<{
      chainId: number;
      input: DemoReadContractInput;
    }> = [];
    const client = wallet.createDemoTokenClient(async (chain, input) => {
      calls.push({ chainId: chain.id, input });
      return '12345';
    });

    await expect(client.getBalance({
      token: {
        chainId: 97,
        address: TOKEN_ADDRESS,
        symbol: 'TST',
        decimals: 18
      },
      owner: OWNER
    })).resolves.toBe(12345n);

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      chainId: 97,
      input: {
        address: TOKEN_ADDRESS,
        functionName: 'balanceOf',
        args: [OWNER]
      }
    });
  });

  it('keeps mock-chain token balances in mockTokenState without readContract', async () => {
    const chainId = 31_337;
    wallet.demoChainRegistry.saveCustomChain({
      id: chainId,
      name: 'Mock Local',
      nativeSymbol: 'MOCK'
    });

    const token = {
      chainId,
      address: TOKEN_ADDRESS,
      symbol: 'MOCK',
      decimals: 18
    } as const;
    wallet.mockTokenState.credit(token, OWNER, 777n);

    let readContractCalls = 0;
    const client = wallet.createDemoTokenClient(async () => {
      readContractCalls += 1;
      return 0n;
    });

    await expect(client.getBalance({ token, owner: OWNER })).resolves.toBe(777n);
    expect(readContractCalls).toBe(0);
  });
});

describe('readDemoErc20Metadata', () => {
  it('reads symbol, decimals, and name from a real-chain ERC20 contract', async () => {
    const calls: string[] = [];

    const token = await wallet.readDemoErc20Metadata(
      { chainId: 97, address: TOKEN_ADDRESS },
      async (_chain, input) => {
        calls.push(input.functionName);
        if (input.functionName === 'symbol') return 'USDT';
        if (input.functionName === 'decimals') return 18;
        if (input.functionName === 'name') return 'Tether USD';
        throw new Error(`Unexpected function ${input.functionName}`);
      }
    );

    expect(calls).toEqual(['symbol', 'decimals', 'name']);
    expect(token).toEqual({
      chainId: 97,
      address: TOKEN_ADDRESS,
      symbol: 'USDT',
      decimals: 18,
      name: 'Tether USD'
    });
  });

  it('rejects metadata auto-detect on mock chains before calling readContract', async () => {
    const chainId = 31_338;
    wallet.demoChainRegistry.saveCustomChain({
      id: chainId,
      name: 'Manual Metadata Chain',
      nativeSymbol: 'MOCK'
    });

    let readContractCalls = 0;
    await expect(wallet.readDemoErc20Metadata(
      { chainId, address: TOKEN_ADDRESS },
      async () => {
        readContractCalls += 1;
        return 'MOCK';
      }
    )).rejects.toThrow('RPC URL');
    expect(readContractCalls).toBe(0);
  });
});
