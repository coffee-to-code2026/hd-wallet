import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assertLoopbackHost,
  envWithCliArgs,
  isLoopbackHost,
  loadLocalServiceConfig,
  parseApprovalUiUrl,
  parseAllowedOrigins,
  parseBoolean,
  parseChains,
  parsePolicy,
  parsePort,
  persistLocalServiceAllowedOrigins,
  removeLocalServiceChain,
  upsertLocalServiceChain
} from './config';

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'hd-wallet-local-service-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('local-service config', () => {
  it('accepts only loopback listen hosts', () => {
    expect(isLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLoopbackHost('127.10.20.30')).toBe(true);
    expect(isLoopbackHost('localhost')).toBe(true);
    expect(isLoopbackHost('::1')).toBe(true);
    expect(isLoopbackHost('0.0.0.0')).toBe(false);
    expect(isLoopbackHost('192.168.1.5')).toBe(false);
    expect(() => assertLoopbackHost('0.0.0.0')).toThrow(/non-loopback/);
  });

  it('parses port and allowed origins', () => {
    expect(parsePort(undefined)).toBe(37987);
    expect(parsePort('18080')).toBe(18080);
    expect(() => parsePort('70000')).toThrow(/Invalid/);
    expect(parseAllowedOrigins('http://127.0.0.1:5173, http://localhost:3000')).toEqual([
      'http://127.0.0.1:5173',
      'http://localhost:3000'
    ]);
  });

  it('parses approval UI config', () => {
    expect(parseApprovalUiUrl(' http://localhost:5173/approval ')).toBe('http://localhost:5173/approval');
    expect(parseApprovalUiUrl(undefined)).toBeUndefined();
    expect(() => parseApprovalUiUrl('hd-wallet://approval')).toThrow(/http\(s\)/);
    expect(parseBoolean('true', false, 'x')).toBe(true);
    expect(parseBoolean('0', true, 'x')).toBe(false);
    expect(parseBoolean(undefined, true, 'x')).toBe(true);
    expect(() => parseBoolean('maybe', false, 'x')).toThrow(/Invalid/);
  });

  it('parses configured RPC chains from env JSON', () => {
    expect(parseChains(JSON.stringify([
      {
        chainId: 97,
        name: 'BSC Testnet',
        rpcUrl: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
        nativeCurrency: { name: 'BNB', symbol: 'tBNB', decimals: 18 }
      }
    ]))).toEqual([
      {
        chainId: 97,
        name: 'BSC Testnet',
        rpcUrl: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
        nativeCurrency: { name: 'BNB', symbol: 'tBNB', decimals: 18 }
      }
    ]);
    expect(() => parseChains('not json')).toThrow(/valid JSON/);
    expect(parsePolicy(JSON.stringify({
      enabled: true,
      rules: [{ id: 'warn-high', effect: 'warn', riskLevels: ['high'] }]
    }))).toEqual({
      enabled: true,
      rules: [{ id: 'warn-high', effect: 'warn', riskLevels: ['high'] }]
    });
    expect(() => parsePolicy('not json')).toThrow(/valid policy JSON/);
  });

  it('maps CLI args to local-service env overrides', () => {
    const env = envWithCliArgs({}, [
      '--host', 'localhost',
      '--port=40001',
      '--vault-dir', '/tmp/hd-wallet-test',
      '--allowed-origin', 'http://127.0.0.1:5173',
      '--allowed-origin=http://localhost:3000',
      '--config', '/tmp/hd-wallet-test/config.json',
      '--token', 'abcdefghijklmnopqrstuvwxyz123456',
      '--default-chain-id', '97',
      '--approval-ui-url', 'http://localhost:5173/',
      '--policy', '{"enabled":true,"rules":[]}',
      '--auto-open-approval-ui'
    ]);
    expect(env).toMatchObject({
      HD_WALLET_LOCAL_HOST: 'localhost',
      HD_WALLET_LOCAL_PORT: '40001',
      HD_WALLET_LOCAL_VAULT_DIR: '/tmp/hd-wallet-test',
      HD_WALLET_LOCAL_ALLOWED_ORIGINS: 'http://127.0.0.1:5173,http://localhost:3000',
      HD_WALLET_LOCAL_CONFIG_FILE: '/tmp/hd-wallet-test/config.json',
      HD_WALLET_LOCAL_TOKEN: 'abcdefghijklmnopqrstuvwxyz123456',
      HD_WALLET_LOCAL_DEFAULT_CHAIN_ID: '97',
      HD_WALLET_LOCAL_APPROVAL_UI_URL: 'http://localhost:5173/',
      HD_WALLET_LOCAL_POLICY: '{"enabled":true,"rules":[]}',
      HD_WALLET_LOCAL_AUTO_OPEN_APPROVAL_UI: 'true'
    });
    expect(() => envWithCliArgs({}, ['--host'])).toThrow(/requires a value/);
    expect(() => envWithCliArgs({}, ['--unknown', 'x'])).toThrow(/Unknown/);
  });



  it('accepts a short fixed token from config in dev mode', async () => {
    const vaultDir = await tempDir();
    const configFile = join(vaultDir, 'local-service.json');
    await writeFile(configFile, JSON.stringify({
      token: 'wozijidetoken',
      allowedOrigins: ['http://127.0.0.1:5173'],
      approvalUiUrl: 'http://localhost:5173/',
      autoOpenApprovalUi: true,
      policy: {
        enabled: true,
        rules: [{ id: 'warn-high', effect: 'warn', riskLevels: ['high'] }]
      },
      defaultChainId: 97,
      chains: [
        {
          chainId: 97,
          name: 'BSC Testnet',
          rpcUrl: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
          nativeCurrency: { name: 'BNB', symbol: 'tBNB', decimals: 18 }
        }
      ]
    }));

    const config = await loadLocalServiceConfig({
      NODE_ENV: 'development',
      HD_WALLET_LOCAL_VAULT_DIR: vaultDir,
      HD_WALLET_LOCAL_CONFIG_FILE: configFile
    });

    expect(config.token).toBe('wozijidetoken');
    expect(config.tokenSource).toBe('file');
    expect(config.allowedOrigins).toEqual(['http://127.0.0.1:5173']);
    expect(config.approvalUiUrl).toBe('http://localhost:5173/');
    expect(config.autoOpenApprovalUi).toBe(true);
    expect(config.defaultChainId).toBe(97);
    expect(config.policy).toEqual({
      enabled: true,
      rules: [{ id: 'warn-high', effect: 'warn', riskLevels: ['high'] }]
    });
    expect(config.chains).toEqual([
      {
        chainId: 97,
        name: 'BSC Testnet',
        rpcUrl: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
        nativeCurrency: { name: 'BNB', symbol: 'tBNB', decimals: 18 }
      }
    ]);
  });

  it('allows env to override and disable approval UI auto-open', async () => {
    const vaultDir = await tempDir();
    const configFile = join(vaultDir, 'local-service.json');
    await writeFile(configFile, JSON.stringify({
      token: 'wozijidetoken',
      approvalUiUrl: 'http://localhost:5173/',
      autoOpenApprovalUi: true
    }));

    const config = await loadLocalServiceConfig({
      NODE_ENV: 'development',
      HD_WALLET_LOCAL_VAULT_DIR: vaultDir,
      HD_WALLET_LOCAL_CONFIG_FILE: configFile,
      HD_WALLET_LOCAL_APPROVAL_UI_URL: 'http://127.0.0.1:5173/wallet',
      HD_WALLET_LOCAL_AUTO_OPEN_APPROVAL_UI: 'false'
    });

    expect(config.approvalUiUrl).toBe('http://127.0.0.1:5173/wallet');
    expect(config.autoOpenApprovalUi).toBe(false);
  });

  it('generates and persists a local bearer token', async () => {
    const vaultDir = await tempDir();
    const first = await loadLocalServiceConfig({
      HD_WALLET_LOCAL_VAULT_DIR: vaultDir,
      HD_WALLET_LOCAL_ALLOWED_ORIGINS: 'http://127.0.0.1:5173'
    });
    expect(first.tokenSource).toBe('generated');
    expect(first.token.length).toBeGreaterThanOrEqual(32);
    expect(first.allowedOrigins).toEqual(['http://127.0.0.1:5173']);

    const raw = JSON.parse(await readFile(first.configFile, 'utf8')) as { token: string };
    expect(raw.token).toBe(first.token);

    const second = await loadLocalServiceConfig({ HD_WALLET_LOCAL_VAULT_DIR: vaultDir });
    expect(second.tokenSource).toBe('file');
    expect(second.token).toBe(first.token);
  });

  it('persists runtime chains and allowed origins back into daemon config', async () => {
    const vaultDir = await tempDir();
    const config = await loadLocalServiceConfig({ HD_WALLET_LOCAL_VAULT_DIR: vaultDir });
    await upsertLocalServiceChain(config, {
      chainId: 97,
      name: 'BSC Testnet',
      rpcUrl: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
      nativeCurrency: { name: 'BNB', symbol: 'tBNB', decimals: 18 }
    });
    await persistLocalServiceAllowedOrigins(config, ['http://127.0.0.1:5173', 'http://127.0.0.1:5173', 'http://localhost:3000']);

    const reloaded = await loadLocalServiceConfig({ HD_WALLET_LOCAL_VAULT_DIR: vaultDir });
    expect(reloaded.chains).toEqual([
      {
        chainId: 97,
        name: 'BSC Testnet',
        rpcUrl: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
        nativeCurrency: { name: 'BNB', symbol: 'tBNB', decimals: 18 }
      }
    ]);
    expect(reloaded.allowedOrigins).toEqual(['http://127.0.0.1:5173', 'http://localhost:3000']);

    await removeLocalServiceChain(reloaded, 97);
    const afterRemove = await loadLocalServiceConfig({ HD_WALLET_LOCAL_VAULT_DIR: vaultDir });
    expect(afterRemove.chains).toEqual([]);
  });
});
