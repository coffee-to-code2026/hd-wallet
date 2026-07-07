import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadLocalServiceConfig } from '../config';
import { createChainRoutes } from './chain';

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'hd-wallet-local-service-chain-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('local-service chain routes', () => {
  it('validates custom chain RPC before adding and persisting daemon config', async () => {
    const vaultDir = await tempDir();
    const config = await loadLocalServiceConfig({ HD_WALLET_LOCAL_VAULT_DIR: vaultDir });
    const calls: string[] = [];
    const validateChainRpc = vi.fn(async () => {
      calls.push('validate');
      return { chainId: 31337 };
    });
    const createChainConfig = vi.fn((chain) => {
      calls.push('create');
      return {
        chainId: chain.chainId,
        name: chain.name,
        nativeCurrency: chain.nativeCurrency,
        rpcUrl: chain.rpcUrl,
        client: {}
      };
    });
    const addChain = vi.fn(async (chain) => {
      calls.push('add');
      return { chainId: chain.chainId, name: chain.name };
    });
    const route = createChainRoutes().find((candidate) => candidate.method === 'POST' && candidate.path === '/chains');

    await expect(route?.handler({
      config,
      body: {
        chainId: 31337,
        name: 'Local Devnet',
        rpcUrl: 'http://127.0.0.1:8545',
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }
      },
      runtime: {
        validateChainRpc,
        createChainConfig,
        service: {
          chain: { addChain }
        }
      }
    } as never)).resolves.toEqual({ chainId: 31337, name: 'Local Devnet' });

    expect(calls).toEqual(['validate', 'create', 'add']);
    expect(validateChainRpc).toHaveBeenCalledWith({
      chainId: 31337,
      name: 'Local Devnet',
      rpcUrl: 'http://127.0.0.1:8545',
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }
    });
    expect(config.chains.map((chain) => chain.chainId)).toEqual([31337]);
  });

  it('does not add or persist a custom chain when RPC validation fails', async () => {
    const vaultDir = await tempDir();
    const config = await loadLocalServiceConfig({ HD_WALLET_LOCAL_VAULT_DIR: vaultDir });
    const validateChainRpc = vi.fn(async () => {
      throw new Error('RPC chain ID mismatch. Expected 31337, got 1.');
    });
    const createChainConfig = vi.fn();
    const addChain = vi.fn();
    const route = createChainRoutes().find((candidate) => candidate.method === 'POST' && candidate.path === '/chains');

    await expect(route?.handler({
      config,
      body: {
        chainId: 31337,
        name: 'Wrong RPC',
        rpcUrl: 'http://127.0.0.1:8545',
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }
      },
      runtime: {
        validateChainRpc,
        createChainConfig,
        service: {
          chain: { addChain }
        }
      }
    } as never)).rejects.toThrow('RPC chain ID mismatch');

    expect(createChainConfig).not.toHaveBeenCalled();
    expect(addChain).not.toHaveBeenCalled();
    expect(config.chains).toEqual([]);
  });

  it('deletes runtime and persisted custom chain config', async () => {
    const vaultDir = await tempDir();
    const config = await loadLocalServiceConfig({
      HD_WALLET_LOCAL_VAULT_DIR: vaultDir,
      HD_WALLET_LOCAL_CHAINS: JSON.stringify([
        {
          chainId: 97,
          name: 'BSC Testnet',
          rpcUrl: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
          nativeCurrency: { name: 'BNB', symbol: 'tBNB', decimals: 18 }
        },
        {
          chainId: 31337,
          name: 'Local Devnet',
          rpcUrl: 'http://127.0.0.1:8545',
          nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }
        }
      ])
    });
    const removeChain = vi.fn(async () => ({ ok: true as const, selected: { chainId: 97, name: 'BSC Testnet' } }));
    const route = createChainRoutes().find((candidate) => candidate.method === 'DELETE' && candidate.path === '/chains');

    await expect(route?.handler({
      config,
      body: { chainId: 31337 },
      runtime: {
        service: {
          chain: { removeChain }
        }
      }
    } as never)).resolves.toEqual({ ok: true, selected: { chainId: 97, name: 'BSC Testnet' } });

    expect(removeChain).toHaveBeenCalledWith({ chainId: 31337 });
    expect(config.chains.map((chain) => chain.chainId)).toEqual([97]);
  });
});
