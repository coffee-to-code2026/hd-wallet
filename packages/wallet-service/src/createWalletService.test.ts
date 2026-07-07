import { describe, expect, it, vi } from 'vitest';
import { RESET_DEVICE_CONFIRMATION, WalletError, type KdfParams, type WalletAgentSigner, type WalletHardwareSigner, type WalletSecureUnlockAdapter, type WalletServiceEvent } from '@hd-wallet/shared';
import { createWebCryptoWalletCryptoAdapter, deriveEvmAccount, MemoryStorageAdapter } from '@hd-wallet/wallet-core';
import { privateKeyToAccount } from 'viem/accounts';
import { createLocalApprovalController } from './approval';
import { createWalletService } from './createWalletService';
import { LoginGuard } from './loginGuard';
import { createLocalPolicyEngine } from './policy';
import { createStaticTransactionSimulator } from './simulation';

const TEST_KDF: KdfParams = { name: 'scrypt', N: 1024, r: 8, p: 1, dkLen: 32 };
const PASSWORD = 'password-123';
const MNEMONIC = 'test test test test test test test test test test test junk';
const PRIVATE_KEY = '0x59c6995e998f97a5a0044966f094538e2dcc389d920d0c06fe9c2e4f4f81a292' as const;
const TYPED_DATA = {
  domain: { name: 'HD Wallet Service Kit', version: '1', chainId: 1 },
  primaryType: 'Mail',
  types: {
    Mail: [{ name: 'contents', type: 'string' }]
  },
  message: { contents: 'service typed hello' }
} as const;
const HASH = '0x1111111111111111111111111111111111111111111111111111111111111111' as const;
const RECIPIENT = '0x00000000000000000000000000000000000000aa' as const;
const HARDWARE_ADDRESS = '0x0000000000000000000000000000000000000abc' as const;
const AGENT_ADDRESS = '0x0000000000000000000000000000000000000def' as const;
const TOKEN = {
  chainId: 1,
  address: '0x0000000000000000000000000000000000000b0b',
  symbol: 'MOCK',
  decimals: 18,
  name: 'Mock Token'
} as const;

function createService(storage = new MemoryStorageAdapter(), now = () => Date.now()) {
  let id = 0;
  return createWalletService({
    storage,
    crypto: createWebCryptoWalletCryptoAdapter(),
    kdfParams: TEST_KDF,
    now,
    createId: () => `account-${++id}`,
    autoLockMinutes: 15
  });
}

async function flushMicrotasks(times = 3): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await Promise.resolve();
  }
}

function abiAddress(address: `0x${string}`): string {
  return address.slice(2).toLowerCase().padStart(64, '0');
}

function abiUint(value: bigint): string {
  return value.toString(16).padStart(64, '0');
}

function mockChainClient(chainId: number, calls: Record<string, unknown>[], balance: bigint) {
  return {
    chainId,
    getBalance: async (input: { address: `0x${string}` }) => {
      calls.push({ op: 'getBalance', chainId, ...input });
      return balance;
    },
    getTransactionCount: async (input: { address: `0x${string}` }) => {
      calls.push({ op: 'getTransactionCount', chainId, ...input });
      return chainId;
    },
    estimateGas: async (input: { account: `0x${string}`; to: `0x${string}`; value: bigint; data?: `0x${string}` }) => {
      calls.push({ op: 'estimateGas', chainId, ...input });
      return BigInt(21_000 + chainId);
    },
    estimateFees: async () => {
      calls.push({ op: 'estimateFees', chainId });
      return { gasPrice: BigInt(chainId) };
    },
    sendRawTransaction: async (input: { serializedTransaction: `0x${string}` }) => {
      calls.push({ op: 'sendRawTransaction', chainId, ...input });
      return HASH;
    }
  };
}

describe('createWalletService', () => {
  it('wraps auth/account APIs and trims secret fields', async () => {
    const service = createService();
    expect(await service.auth.isInitialized()).toBe(false);
    const setup = await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    expect(await service.auth.isInitialized()).toBe(true);
    expect(await service.auth.isUnlocked()).toBe(true);
    expect(await service.auth.isBackedUp()).toBe(true);
    expect(setup.account).toMatchObject({ id: 'account-1', type: 'hd' });
    expect(setup.account).not.toHaveProperty('hdIndex');

    const accounts = await service.accounts.listAccounts();
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).not.toHaveProperty('key');
    expect(accounts[0]).not.toHaveProperty('path');
  });

  it('emits public service events for auth, backup, and account transitions', async () => {
    let now = 1_000_000;
    const service = createService(new MemoryStorageAdapter(), () => now);
    const events: WalletServiceEvent[] = [];
    const accountEvents: WalletServiceEvent<'accountsChanged'>[] = [];
    const unsubscribe = service.events.subscribe((event) => {
      events.push(event);
    });
    const unsubscribeAccounts = service.events.on('accountsChanged', (event) => {
      accountEvents.push(event);
    });

    const setup = await service.auth.setup({ password: PASSWORD });
    expect(events).toContainEqual(expect.objectContaining({
      type: 'unlocked',
      at: now,
      accounts: [setup.account],
      selected: setup.account,
      backedUp: false
    }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'backupChanged', backedUp: false }));
    expect(JSON.stringify(events)).not.toContain(setup.mnemonic);

    await service.auth.confirmBackup();
    expect(events).toContainEqual(expect.objectContaining({ type: 'backupChanged', backedUp: true }));

    const imported = await service.accounts.importPrivateKey({ privateKey: PRIVATE_KEY, name: 'Ops key' });
    expect(accountEvents.at(-1)?.accounts.map((account) => account.id)).toEqual([setup.account.id, imported.id]);
    expect(JSON.stringify(events)).not.toContain(PRIVATE_KEY);

    await service.accounts.selectAccount({ accountId: setup.account.id });
    expect(events).toContainEqual(expect.objectContaining({
      type: 'selectedAccountChanged',
      account: expect.objectContaining({ id: setup.account.id })
    }));

    await service.auth.lock();
    expect(events).toContainEqual(expect.objectContaining({ type: 'locked' }));
    expect(accountEvents.at(-1)).toMatchObject({ accounts: [], selected: null });

    const countBeforeUnsubscribe = events.length;
    unsubscribe();
    unsubscribeAccounts();
    now += 1;
    await service.auth.unlock({ password: PASSWORD });
    expect(events).toHaveLength(countBeforeUnsubscribe);
  });

  it('returns LOCKED for account APIs after lock and clears storage on reset', async () => {
    const storage = new MemoryStorageAdapter();
    const service = createService(storage);
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    await service.auth.lock();
    await expect(service.accounts.listAccounts()).rejects.toMatchObject({ code: 'LOCKED' });
    await expect(service.auth.resetDevice({ password: 'wrong-password', confirmation: RESET_DEVICE_CONFIRMATION })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    expect(storage.snapshot().current).not.toBeNull();
    await expect(service.auth.resetDevice({ password: PASSWORD, confirmation: 'wrong confirmation' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await service.auth.resetDevice({ password: PASSWORD, confirmation: RESET_DEVICE_CONFIRMATION });
    expect(await service.auth.isInitialized()).toBe(false);
    expect(storage.snapshot().current).toBeNull();
  });

  it('requires fresh password to peek a pending backup mnemonic', async () => {
    const service = createService();
    const setup = await service.auth.setup({ password: PASSWORD });

    await expect(service.auth.peekMnemonicForBackup({ password: 'wrong-password' })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(service.auth.peekMnemonicForBackup({ password: PASSWORD })).resolves.toBe(setup.mnemonic);

    await service.auth.confirmBackup();
    await expect(service.auth.peekMnemonicForBackup({ password: PASSWORD })).rejects.toMatchObject({ code: 'ALREADY_BACKED_UP' });
  });

  it('counts export and imported-account removal fresh password failures toward lockout', async () => {
    let now = 1_000_000;
    const createGuardedService = () => {
      let id = 0;
      return createWalletService({
        storage: new MemoryStorageAdapter(),
        crypto: createWebCryptoWalletCryptoAdapter(),
        kdfParams: TEST_KDF,
        now: () => now,
        createId: () => `account-${++id}`,
        loginGuard: new LoginGuard({ now: () => now, freeAttempts: 1, baseLockMs: 30_000 })
      });
    };

    const exportService = createGuardedService();
    await exportService.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const exportTarget = await exportService.accounts.importPrivateKey({ privateKey: PRIVATE_KEY, name: 'Ops key' });
    await expect(exportService.accounts.exportPrivateKey({ accountId: exportTarget.id, password: 'wrong-password' })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(exportService.accounts.exportPrivateKey({ accountId: exportTarget.id, password: 'wrong-password' })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(exportService.accounts.exportPrivateKey({ accountId: exportTarget.id, password: PASSWORD })).rejects.toMatchObject({ code: 'LOCKED_OUT' });
    now += 30_001;
    await expect(exportService.accounts.exportPrivateKey({ accountId: exportTarget.id, password: PASSWORD })).resolves.toEqual({ privateKey: PRIVATE_KEY });

    const removeService = createGuardedService();
    await removeService.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const removeTarget = await removeService.accounts.importPrivateKey({ privateKey: PRIVATE_KEY, name: 'Ops key' });
    await expect(removeService.accounts.removeImportedAccount({ accountId: removeTarget.id, password: 'wrong-password' })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(removeService.accounts.removeImportedAccount({ accountId: removeTarget.id, password: 'wrong-password' })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(removeService.accounts.removeImportedAccount({ accountId: removeTarget.id, password: PASSWORD })).rejects.toMatchObject({ code: 'LOCKED_OUT' });
    expect(await removeService.accounts.listAccounts()).toContainEqual(expect.objectContaining({ id: removeTarget.id }));
    now += 30_001;
    await expect(removeService.accounts.removeImportedAccount({ accountId: removeTarget.id, password: PASSWORD })).resolves.toEqual({ ok: true });
    expect(await removeService.accounts.listAccounts({ includeHidden: true })).not.toContainEqual(expect.objectContaining({ id: removeTarget.id }));
  });

  it('changes the vault password through auth API and keeps secure unlock in sync', async () => {
    const storage = new MemoryStorageAdapter();
    let storedSecret: string | null = null;
    const secureUnlockAdapter: WalletSecureUnlockAdapter = {
      isAvailable: vi.fn(async () => true),
      isEnabled: vi.fn(async () => storedSecret !== null),
      storeSecret: vi.fn(async ({ password }) => {
        storedSecret = password;
      }),
      loadSecret: vi.fn(async () => {
        if (!storedSecret) throw new Error('missing secret');
        return storedSecret;
      }),
      removeSecret: vi.fn(async () => {
        storedSecret = null;
      })
    };
    const service = createWalletService({
      storage,
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      createId: (() => {
        let id = 0;
        return () => `account-${++id}`;
      })(),
      secureUnlockAdapter
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const imported = await service.accounts.importPrivateKey({ privateKey: PRIVATE_KEY, name: 'Ops key' });
    await service.auth.enableSecureUnlock({ password: PASSWORD });
    expect(storedSecret).toBe(PASSWORD);

    await expect(service.auth.changePassword({
      currentPassword: 'wrong-password',
      newPassword: 'new-password-123'
    })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(service.auth.changePassword({
      currentPassword: PASSWORD,
      newPassword: 'new-password-123'
    })).resolves.toEqual({ ok: true });

    expect(storedSecret).toBe('new-password-123');
    expect(storage.snapshot().backup).toBe(storage.snapshot().current);
    await expect(service.accounts.exportPrivateKey({ accountId: imported.id, password: PASSWORD })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(service.accounts.exportPrivateKey({ accountId: imported.id, password: 'new-password-123' })).resolves.toEqual({ privateKey: PRIVATE_KEY });

    await service.auth.lock();
    await expect(service.auth.unlock({ password: PASSWORD })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(service.auth.unlockWithSecureUnlock()).resolves.toEqual({ ok: true });
    await expect(service.accounts.selectedAccount()).resolves.toMatchObject({ id: imported.id });
  });

  it('supports host-provided secure unlock adapter without bypassing password verification', async () => {
    const storage = new MemoryStorageAdapter();
    let storedSecret: string | null = null;
    const secureUnlockAdapter: WalletSecureUnlockAdapter = {
      isAvailable: vi.fn(async () => true),
      isEnabled: vi.fn(async () => storedSecret !== null),
      storeSecret: vi.fn(async ({ password }) => {
        storedSecret = password;
      }),
      loadSecret: vi.fn(async () => {
        if (!storedSecret) throw new Error('missing secret');
        return storedSecret;
      }),
      removeSecret: vi.fn(async () => {
        storedSecret = null;
      })
    };
    const service = createWalletService({
      storage,
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      createId: () => 'account-id',
      secureUnlockAdapter
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    await expect(service.auth.isSecureUnlockEnabled()).resolves.toBe(false);
    await expect(service.auth.enableSecureUnlock({ password: 'wrong-password' })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    expect(storedSecret).toBeNull();

    await expect(service.auth.enableSecureUnlock({ password: PASSWORD })).resolves.toEqual({ ok: true });
    expect(storedSecret).toBe(PASSWORD);
    await expect(service.auth.isSecureUnlockEnabled()).resolves.toBe(true);

    await service.auth.lock();
    await expect(service.auth.unlockWithSecureUnlock()).resolves.toEqual({ ok: true });
    await expect(service.accounts.selectedAccount()).resolves.toMatchObject({ id: 'account-id' });

    await service.auth.disableSecureUnlock();
    expect(storedSecret).toBeNull();
    await service.auth.lock();
    await expect(service.auth.unlockWithSecureUnlock()).rejects.toMatchObject({ code: 'SECURE_UNLOCK_UNAVAILABLE' });

    await service.auth.unlock({ password: PASSWORD });
    await service.auth.enableSecureUnlock({ password: PASSWORD });
    await service.auth.resetDevice({ password: PASSWORD, confirmation: RESET_DEVICE_CONFIRMATION });
    expect(storedSecret).toBeNull();
    expect(storage.snapshot().current).toBeNull();
  });

  it('reports secure unlock as disabled when no adapter is configured', async () => {
    const service = createService();
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    await expect(service.auth.isSecureUnlockEnabled()).resolves.toBe(false);
    await expect(service.auth.enableSecureUnlock({ password: PASSWORD })).rejects.toMatchObject({ code: 'SECURE_UNLOCK_NOT_CONFIGURED' });
    await expect(service.auth.unlockWithSecureUnlock()).rejects.toMatchObject({ code: 'SECURE_UNLOCK_NOT_CONFIGURED' });
  });

  it('reads balance and sends native transfer through the configured chain client', async () => {
    const calls: Record<string, unknown>[] = [];
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      createId: () => 'account-id',
      chainClient: {
        chainId: 1,
        getBalance: async (input) => {
          calls.push({ op: 'getBalance', ...input });
          return 123n;
        },
        getTransactionCount: async (input) => {
          calls.push({ op: 'getTransactionCount', ...input });
          return 7;
        },
        estimateGas: async (input) => {
          calls.push({ op: 'estimateGas', ...input });
          return 21_000n;
        },
        estimateFees: async () => {
          calls.push({ op: 'estimateFees' });
          return { maxFeePerGas: 3n, maxPriorityFeePerGas: 1n };
        },
        sendRawTransaction: async (input) => {
          calls.push({ op: 'sendRawTransaction', ...input });
          return HASH;
        }
      }
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    await expect(service.chain.getBalance()).resolves.toMatchObject({
      account: { id: 'account-id' },
      balance: 123n
    });

    const transfer = await service.chain.transferNative({ to: RECIPIENT, value: 42n });
    expect(transfer.hash).toBe(HASH);
    expect(transfer.serializedTransaction).toMatch(/^0x[a-f0-9]+$/i);
    expect(calls.map((item) => item.op)).toEqual([
      'getBalance',
      'getTransactionCount',
      'estimateGas',
      'estimateFees',
      'sendRawTransaction'
    ]);
  });

  it('supports watch-only accounts for public balance reads but blocks signing operations', async () => {
    const watchAddress = deriveEvmAccount(MNEMONIC, 8).address;
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      chainClient: {
        chainId: 1,
        getBalance: async ({ address }) => address === watchAddress ? 999n : 0n,
        getTransactionCount: async () => 0,
        estimateGas: async () => 21_000n,
        estimateFees: async () => ({ gasPrice: 1n }),
        sendRawTransaction: async () => HASH
      }
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const watch = await service.accounts.addWatchAccount({ address: watchAddress, name: 'Watch treasury' });

    await expect(service.chain.getBalance()).resolves.toMatchObject({
      account: { id: watch.id, type: 'watch' },
      balance: 999n
    });
    await expect(service.sign.signMessage({ message: 'watch cannot sign' })).rejects.toMatchObject({ code: 'NO_PRIVATE_KEY' });
    await expect(service.chain.transferNative({ to: RECIPIENT, value: 1n })).rejects.toMatchObject({ code: 'NO_PRIVATE_KEY' });

    await service.accounts.removeWatchAccount({ accountId: watch.id });
    expect(await service.accounts.listAccounts({ includeHidden: true })).toHaveLength(1);
  });

  it('reads token balance and sends ERC20 transfer through the chain signing pipeline', async () => {
    const calls: Record<string, unknown>[] = [];
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      createId: () => 'account-id',
      tokenClient: {
        getBalance: async (input) => {
          calls.push({ op: 'tokenBalance', ...input });
          return 456n;
        }
      },
      chainClient: {
        chainId: 1,
        getBalance: async () => 0n,
        getTransactionCount: async (input) => {
          calls.push({ op: 'getTransactionCount', ...input });
          return 2;
        },
        estimateGas: async (input) => {
          calls.push({ op: 'estimateGas', ...input });
          return 65_000n;
        },
        estimateFees: async () => {
          calls.push({ op: 'estimateFees' });
          return { maxFeePerGas: 3n, maxPriorityFeePerGas: 1n };
        },
        sendRawTransaction: async (input) => {
          calls.push({ op: 'sendRawTransaction', ...input });
          return HASH;
        }
      }
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    await expect(service.tokens.getBalance({ token: TOKEN })).resolves.toMatchObject({
      account: { id: 'account-id' },
      token: TOKEN,
      balance: 456n
    });

    const transfer = await service.tokens.transfer({ token: TOKEN, to: RECIPIENT, amount: 42n });
    expect(transfer).toMatchObject({ hash: HASH, token: TOKEN, amount: 42n });
    const gasCall = calls.find((call) => call.op === 'estimateGas');
    expect(gasCall).toMatchObject({
      account: expect.any(String),
      to: TOKEN.address,
      value: 0n
    });
    expect(String(gasCall?.data)).toMatch(/^0xa9059cbb/);
    expect(calls.map((item) => item.op)).toEqual([
      'tokenBalance',
      'getTransactionCount',
      'estimateGas',
      'estimateFees',
      'sendRawTransaction'
    ]);
  });

  it('discovers used HD accounts with gap-limit scanning and can recover selected indexes', async () => {
    const existing = deriveEvmAccount(MNEMONIC, 0).address;
    const used1 = deriveEvmAccount(MNEMONIC, 1).address;
    const used3 = deriveEvmAccount(MNEMONIC, 3).address;
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      createId: (() => {
        let id = 0;
        return () => `account-${++id}`;
      })(),
      chainClient: {
        chainId: 1,
        getBalance: async ({ address }) => {
          if (address === used3) return 5n;
          if (address === existing) return 1n;
          return 0n;
        },
        getTransactionCount: async ({ address }) => {
          if (address === used1) return 2;
          return 0;
        },
        estimateGas: async () => 21_000n,
        estimateFees: async () => ({ maxFeePerGas: 3n, maxPriorityFeePerGas: 1n }),
        sendRawTransaction: async () => HASH
      }
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    const discovered = await service.accounts.discoverHdAccounts({ gapLimit: 2, maxScan: 5 });
    expect(discovered.startIndex).toBe(1);
    expect(discovered.scannedCount).toBe(5);
    expect(discovered.stoppedBy).toBe('gapLimit');
    expect(discovered.candidates.map((candidate) => ({
      hdIndex: candidate.hdIndex,
      used: candidate.used,
      alreadyAdded: candidate.alreadyAdded,
      balance: candidate.balance,
      transactionCount: candidate.transactionCount
    }))).toEqual([
      { hdIndex: 1, used: true, alreadyAdded: false, balance: 0n, transactionCount: 2 },
      { hdIndex: 2, used: false, alreadyAdded: false, balance: 0n, transactionCount: 0 },
      { hdIndex: 3, used: true, alreadyAdded: false, balance: 5n, transactionCount: 0 },
      { hdIndex: 4, used: false, alreadyAdded: false, balance: 0n, transactionCount: 0 },
      { hdIndex: 5, used: false, alreadyAdded: false, balance: 0n, transactionCount: 0 }
    ]);

    const recovered = await service.accounts.recoverHdAccounts({ hdIndexes: [3, 1, 3] });
    expect(recovered.map((account) => account.address)).toEqual([
      deriveEvmAccount(MNEMONIC, 1).address,
      deriveEvmAccount(MNEMONIC, 3).address
    ]);

    const accounts = await service.accounts.listAccounts({ includeHidden: true });
    expect(accounts.map((account) => account.address)).toEqual([
      deriveEvmAccount(MNEMONIC, 0).address,
      deriveEvmAccount(MNEMONIC, 1).address,
      deriveEvmAccount(MNEMONIC, 3).address
    ]);
  });

  it('exposes a minimal EIP-1193 provider through the existing approval and chain pipeline', async () => {
    const calls: Record<string, unknown>[] = [];
    const approval = createLocalApprovalController();
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      createId: (() => {
        let id = 0;
        return () => `account-${++id}`;
      })(),
      createApprovalId: () => 'provider-approval',
      approvalRequester: approval,
      chainClient: {
        chainId: 1,
        getBalance: async (input) => {
          calls.push({ op: 'getBalance', ...input });
          return 321n;
        },
        getTransactionCount: async (input) => {
          calls.push({ op: 'getTransactionCount', ...input });
          return 9;
        },
        estimateGas: async (input) => {
          calls.push({ op: 'estimateGas', ...input });
          return 44_000n;
        },
        estimateFees: async () => {
          calls.push({ op: 'estimateFees' });
          return { maxFeePerGas: 7n, maxPriorityFeePerGas: 2n };
        },
        sendRawTransaction: async (input) => {
          calls.push({ op: 'sendRawTransaction', ...input });
          return HASH;
        }
      }
    });

    const setup = await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const providerAccountEvents: unknown[] = [];
    const onAccountsChanged = (payload: unknown) => providerAccountEvents.push(payload);
    service.provider.on('accountsChanged', onAccountsChanged);
    await service.accounts.addWatchAccount({ address: deriveEvmAccount(MNEMONIC, 9).address, name: 'Watch only' });
    expect(providerAccountEvents.at(-1)).toEqual([setup.account.address]);

    await expect(service.provider.request({ method: 'eth_requestAccounts' })).resolves.toEqual([setup.account.address]);
    await expect(service.provider.request({ method: 'eth_chainId' })).resolves.toBe('0x1');
    await expect(service.provider.request({ method: 'net_version' })).resolves.toBe('1');
    await expect(service.provider.request({ method: 'eth_getBalance', params: [setup.account.address, 'latest'] })).resolves.toBe('0x141');

    const signedMessage = service.provider.request({
      method: 'personal_sign',
      params: ['0x6869', setup.account.address]
    });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({
      id: 'provider-approval',
      kind: 'signMessage',
      account: { id: setup.account.id }
    });
    approval.approve('provider-approval');
    await expect(signedMessage).resolves.toMatch(/^0x[a-f0-9]+$/i);

    const signedTypedData = service.provider.request({
      method: 'eth_signTypedData_v4',
      params: [setup.account.address, JSON.stringify(TYPED_DATA)]
    });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({ kind: 'signTypedData' });
    approval.approve('provider-approval');
    await expect(signedTypedData).resolves.toMatch(/^0x[a-f0-9]+$/i);

    const sent = service.provider.request({
      method: 'eth_sendTransaction',
      params: [{
        from: setup.account.address,
        to: RECIPIENT,
        value: '0x2a',
        data: '0x',
        chainId: '0x1'
      }]
    });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({ kind: 'signTransaction' });
    approval.approve('provider-approval');
    await expect(sent).resolves.toBe(HASH);
    expect(calls.map((call) => call.op)).toEqual([
      'getBalance',
      'getTransactionCount',
      'estimateGas',
      'estimateFees',
      'sendRawTransaction'
    ]);

    await expect(service.provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x2' }] }))
      .rejects.toMatchObject({ code: 'CHAIN_SWITCH_UNSUPPORTED' });
    await expect(service.provider.request({ method: 'eth_unknown' }))
      .rejects.toMatchObject({ code: 'UNSUPPORTED_METHOD' });

    await service.auth.lock();
    expect(providerAccountEvents.at(-1)).toEqual([]);
    service.provider.removeListener('accountsChanged', onAccountsChanged);
  });

  it('passes supported read-only provider RPC methods through the configured chain client', async () => {
    const calls: Record<string, unknown>[] = [];
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      chainClient: {
        chainId: 1,
        getBalance: async () => 0n,
        getTransactionCount: async () => 0,
        estimateGas: async () => 21_000n,
        estimateFees: async () => ({ gasPrice: 1n }),
        sendRawTransaction: async () => HASH,
        request: async (input) => {
          calls.push(input);
          if (input.method === 'eth_blockNumber') return '0x10';
          if (input.method === 'eth_call') return '0x1234';
          return null;
        }
      }
    });

    await expect(service.provider.request({ method: 'eth_blockNumber' })).resolves.toBe('0x10');
    await expect(service.provider.request({
      method: 'eth_call',
      params: [{ to: RECIPIENT, data: '0x12345678' }, 'latest']
    })).resolves.toBe('0x1234');
    expect(calls).toEqual([
      { method: 'eth_blockNumber', params: [] },
      { method: 'eth_call', params: [{ to: RECIPIENT, data: '0x12345678' }, 'latest'] }
    ]);
  });

  it('supports multi-chain registry selection across chain APIs and provider switching', async () => {
    const calls: Record<string, unknown>[] = [];
    const approval = createLocalApprovalController();
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      createId: () => 'account-id',
      createApprovalId: () => 'multi-chain-approval',
      approvalRequester: approval,
      defaultChainId: 1,
      chainClients: [
        {
          chainId: 1,
          name: 'Mainnet',
          nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
          client: mockChainClient(1, calls, 111n)
        },
        {
          chainId: 137,
          name: 'Polygon',
          nativeCurrency: { name: 'POL', symbol: 'POL', decimals: 18 },
          client: mockChainClient(137, calls, 222n)
        }
      ]
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const chainEvents: WalletServiceEvent<'chainChanged'>[] = [];
    const providerChainEvents: unknown[] = [];
    service.events.on('chainChanged', (event) => chainEvents.push(event));
    service.provider.on('chainChanged', (event) => providerChainEvents.push(event));

    await expect(service.chain.listChains()).resolves.toEqual([
      {
        chainId: 1,
        name: 'Mainnet',
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }
      },
      {
        chainId: 137,
        name: 'Polygon',
        nativeCurrency: { name: 'POL', symbol: 'POL', decimals: 18 }
      }
    ]);
    await expect(service.chain.selectedChain()).resolves.toMatchObject({ chainId: 1, name: 'Mainnet' });
    await expect(service.chain.getBalance()).resolves.toMatchObject({ balance: 111n, chainId: 1 });
    await expect(service.chain.getBalance({ chainId: 137 })).resolves.toMatchObject({ balance: 222n, chainId: 137 });

    await expect(service.provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x89' }] }))
      .resolves.toBeNull();
    await expect(service.chain.selectedChain()).resolves.toMatchObject({ chainId: 137, name: 'Polygon' });
    await expect(service.provider.request({ method: 'eth_chainId' })).resolves.toBe('0x89');
    expect(chainEvents.at(-1)).toMatchObject({ chain: { chainId: 137, name: 'Polygon' } });
    expect(providerChainEvents.at(-1)).toBe('0x89');

    const sent = service.chain.transferNative({ to: RECIPIENT, value: 1n });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({
      kind: 'signTransaction',
      payload: { transaction: { chainId: 137 } }
    });
    approval.approve('multi-chain-approval');
    await expect(sent).resolves.toMatchObject({ hash: HASH });
    expect(calls.filter((call) => call.op === 'sendRawTransaction').at(-1)).toMatchObject({ chainId: 137 });

    const discovered = await service.accounts.discoverHdAccounts({ chainId: 1, gapLimit: 1, maxScan: 1 });
    expect(discovered.chainId).toBe(1);
    expect(calls.some((call) => call.op === 'getTransactionCount' && call.chainId === 1)).toBe(true);

    await expect(service.provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0xa' }] }))
      .rejects.toMatchObject({ code: 'CHAIN_SWITCH_UNSUPPORTED' });
  });

  it('adds runtime chains through chain API and provider wallet_addEthereumChain', async () => {
    const calls: Record<string, unknown>[] = [];
    const factoryCalls: Record<string, unknown>[] = [];
    const chainEvents: WalletServiceEvent<'chainChanged'>[] = [];
    const providerChainEvents: unknown[] = [];
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      defaultChainId: 1,
      chainClients: [
        {
          chainId: 1,
          name: 'Mainnet',
          client: mockChainClient(1, calls, 111n)
        }
      ],
      chainClientFactory: async (chain) => {
        factoryCalls.push(chain);
        return mockChainClient(chain.chainId, calls, BigInt(chain.chainId));
      }
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    service.events.on('chainChanged', (event) => chainEvents.push(event));
    service.provider.on('chainChanged', (event) => providerChainEvents.push(event));

    await expect(service.chain.addChain({
      chainId: 10,
      name: 'Optimism',
      rpcUrl: 'https://optimism.example',
      client: mockChainClient(10, calls, 10n)
    })).resolves.toMatchObject({ chainId: 10, name: 'Optimism' });

    await expect(service.provider.request({
      method: 'wallet_addEthereumChain',
      params: [{
        chainId: '0x2105',
        chainName: 'Base',
        rpcUrls: ['https://base.example'],
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }
      }]
    })).resolves.toBeNull();

    expect(factoryCalls).toEqual([{
      chainId: 8453,
      name: 'Base',
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
      rpcUrl: 'https://base.example'
    }]);
    await expect(service.chain.listChains()).resolves.toEqual([
      { chainId: 1, name: 'Mainnet' },
      { chainId: 10, name: 'Optimism', rpcUrl: 'https://optimism.example' },
      {
        chainId: 8453,
        name: 'Base',
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        rpcUrl: 'https://base.example'
      }
    ]);

    await service.provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x2105' }] });
    await expect(service.provider.request({ method: 'eth_chainId' })).resolves.toBe('0x2105');
    await expect(service.chain.getBalance()).resolves.toMatchObject({ chainId: 8453, balance: 8453n });

    await expect(service.chain.removeChain({ chainId: 8453 })).resolves.toMatchObject({
      ok: true,
      selected: { chainId: 1, name: 'Mainnet' }
    });
    await expect(service.chain.selectedChain()).resolves.toMatchObject({ chainId: 1, name: 'Mainnet' });
    expect(chainEvents.at(-1)).toMatchObject({ chain: { chainId: 1, name: 'Mainnet' } });
    expect(providerChainEvents.at(-1)).toBe('0x1');
    await expect(service.chain.removeChain({ chainId: 10 })).resolves.toMatchObject({
      ok: true,
      selected: { chainId: 1, name: 'Mainnet' }
    });
    await expect(service.chain.listChains()).resolves.toEqual([{ chainId: 1, name: 'Mainnet' }]);
    await expect(service.chain.removeChain({ chainId: 999 })).rejects.toMatchObject({ code: 'CHAIN_CLIENT_NOT_CONFIGURED' });
  });

  it('rejects chain operations when no chain client is configured', async () => {
    const service = createService();
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    await expect(service.chain.getBalance()).rejects.toMatchObject({ code: 'CHAIN_CLIENT_NOT_CONFIGURED' });
    await expect(service.chain.transferNative({ to: RECIPIENT, value: 1n })).rejects.toMatchObject({
      code: 'CHAIN_CLIENT_NOT_CONFIGURED'
    });
    await expect(service.accounts.discoverHdAccounts()).rejects.toMatchObject({ code: 'CHAIN_CLIENT_NOT_CONFIGURED' });
  });

  it('rejects token balance when no token client is configured', async () => {
    const service = createService();
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    await expect(service.tokens.getBalance({ token: TOKEN })).rejects.toMatchObject({ code: 'TOKEN_CLIENT_NOT_CONFIGURED' });
  });

  it('proxies signing through the selected or explicit account without exposing private keys', async () => {
    const service = createService();
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    const selected = await service.accounts.selectedAccount();
    const selectedSignature = await service.sign.signMessage({ message: 'hello from service' });
    expect(selectedSignature).toMatch(/^0x[a-f0-9]+$/i);
    expect(selected?.address).toBeTruthy();

    const imported = await service.accounts.importPrivateKey({ privateKey: PRIVATE_KEY, name: 'Ops key' });
    const importedSigner = privateKeyToAccount(PRIVATE_KEY);
    await expect(service.sign.signTypedData({ accountId: imported.id, ...TYPED_DATA })).resolves.toBe(
      await importedSigner.signTypedData(TYPED_DATA)
    );

    await service.auth.lock();
    await expect(service.sign.signMessage({ message: 'hello from service' })).rejects.toMatchObject({ code: 'LOCKED' });
  });

  it('indexes signing and submitted transaction activity without storing raw signing payloads', async () => {
    let now = 1_000_000;
    let activityId = 0;
    const activityEvents: WalletServiceEvent<'activityChanged'>[] = [];
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      now: () => ++now,
      createId: () => 'account-id',
      createActivityId: () => `activity-${++activityId}`,
      chainClient: {
        chainId: 1,
        getBalance: async () => 0n,
        getTransactionCount: async () => 3,
        estimateGas: async () => 21_000n,
        estimateFees: async () => ({ gasPrice: 1n }),
        sendRawTransaction: async () => HASH
      }
    });
    service.events.on('activityChanged', (event) => activityEvents.push(event));
    const setup = await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    await service.sign.signMessage({ message: 'sensitive message text' });
    await service.sign.signTypedData({ ...TYPED_DATA, message: { contents: 'sensitive typed data' } });
    await service.chain.transferNative({ to: RECIPIENT, value: 42n });
    await service.provider.request({
      method: 'eth_sendTransaction',
      params: [{ from: setup.account.address, to: RECIPIENT, value: '0x1' }]
    });

    const all = await service.activity.list();
    expect(all.map((record) => record.kind)).toEqual([
      'sendTransaction',
      'signTransaction',
      'transferNative',
      'signTransaction',
      'signTypedData',
      'signMessage'
    ]);
    expect(all[0]).toMatchObject({
      id: 'activity-6',
      status: 'submitted',
      account: { id: setup.account.id },
      chainId: 1,
      hash: HASH,
      transaction: { to: RECIPIENT, value: '1', nonce: 3 }
    });
    expect(await service.activity.list({ kind: 'signTransaction', limit: 1 })).toHaveLength(1);
    expect(JSON.stringify(all)).not.toContain('sensitive message text');
    expect(JSON.stringify(all)).not.toContain('sensitive typed data');
    expect(activityEvents.at(-1)?.latest).toMatchObject({ kind: 'sendTransaction' });

    await service.activity.clear({ chainId: 1 });
    expect((await service.activity.list()).map((record) => record.kind)).toEqual(['signTypedData', 'signMessage']);
  });

  it('indexes rejected signing and failed transfer activity without masking the original error', async () => {
    let now = 1_000_000;
    let activityId = 0;
    let approvalId = 0;
    const approval = createLocalApprovalController();
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      now: () => ++now,
      createId: () => 'account-id',
      createApprovalId: () => `approval-${++approvalId}`,
      createActivityId: () => `activity-${++activityId}`,
      approvalRequester: approval,
      chainClient: {
        chainId: 1,
        getBalance: async () => 0n,
        getTransactionCount: async () => 1,
        estimateGas: async () => 21_000n,
        estimateFees: async () => ({ gasPrice: 1n }),
        sendRawTransaction: async () => {
          throw new WalletError('BAD_REQUEST', 'Broadcast failed');
        }
      }
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    const rejected = service.sign.signMessage({ message: 'sensitive rejected message' });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({ id: 'approval-1', kind: 'signMessage' });
    approval.reject('approval-1');
    await expect(rejected).rejects.toMatchObject({ code: 'USER_REJECTED' });

    const failedTransfer = service.chain.transferNative({ to: RECIPIENT, value: 7n });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({ id: 'approval-2', kind: 'signTransaction' });
    approval.approve('approval-2');
    await expect(failedTransfer).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'Broadcast failed' });

    const failed = await service.activity.list({ status: 'failed' });
    expect(failed.map((record) => ({ kind: record.kind, status: record.status, code: record.error?.code }))).toEqual([
      { kind: 'transferNative', status: 'failed', code: 'BAD_REQUEST' },
      { kind: 'signMessage', status: 'failed', code: 'USER_REJECTED' }
    ]);
    expect((await service.activity.list()).map((record) => `${record.kind}:${record.status}`)).toEqual([
      'transferNative:failed',
      'signTransaction:signed',
      'signMessage:failed'
    ]);
    expect(JSON.stringify(await service.activity.list())).not.toContain('sensitive rejected message');
  });

  it('routes hardware account signing through the injected signer and provider account list', async () => {
    const approval = createLocalApprovalController();
    const hardwareCalls: Record<string, unknown>[] = [];
    const hardwareSigner: WalletHardwareSigner = {
      signMessage: vi.fn(async (input) => {
        hardwareCalls.push({ op: 'signMessage', account: input.account, message: input.message });
        return '0xaaaa' as const;
      }),
      signTypedData: vi.fn(async (input) => {
        hardwareCalls.push({ op: 'signTypedData', account: input.account, primaryType: input.primaryType });
        return '0xbbbb' as const;
      }) as WalletHardwareSigner['signTypedData'],
      signTransaction: vi.fn(async (input) => {
        hardwareCalls.push({ op: 'signTransaction', account: input.account, transaction: input.transaction });
        return '0xcccc' as const;
      }) as WalletHardwareSigner['signTransaction']
    };
    const chainCalls: Record<string, unknown>[] = [];
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      createId: (() => {
        let id = 0;
        return () => `account-${++id}`;
      })(),
      createApprovalId: () => 'hardware-approval',
      approvalRequester: approval,
      hardwareSigner,
      chainClient: {
        chainId: 1,
        getBalance: async () => 0n,
        getTransactionCount: async () => 12,
        estimateGas: async () => 21_000n,
        estimateFees: async () => ({ gasPrice: 1n }),
        sendRawTransaction: async (input) => {
          chainCalls.push({ op: 'sendRawTransaction', ...input });
          return HASH;
        }
      }
    });
    const setup = await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    await service.accounts.addWatchAccount({ address: deriveEvmAccount(MNEMONIC, 9).address, name: 'Watch only' });
    const hardware = await service.accounts.addHardwareAccount({
      address: HARDWARE_ADDRESS,
      name: 'Ledger 1',
      device: 'Ledger',
      path: "m/44'/60'/0'/0/0",
      xpub: 'xpub-test-only'
    });

    await expect(service.provider.request({ method: 'eth_accounts' })).resolves.toEqual([
      setup.account.address,
      hardware.address
    ]);

    const messageSignature = service.sign.signMessage({ accountId: hardware.id, message: 'hardware hello' });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({
      id: 'hardware-approval',
      kind: 'signMessage',
      account: { id: hardware.id, type: 'hardware' }
    });
    approval.approve('hardware-approval');
    await expect(messageSignature).resolves.toBe('0xaaaa');

    const typedSignature = service.sign.signTypedData({ accountId: hardware.id, ...TYPED_DATA });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({
      kind: 'signTypedData',
      account: { id: hardware.id, type: 'hardware' }
    });
    approval.approve('hardware-approval');
    await expect(typedSignature).resolves.toBe('0xbbbb');

    const transactionSignature = service.sign.signTransaction({
      accountId: hardware.id,
      transaction: {
        type: 'legacy',
        chainId: 1,
        nonce: 1,
        gas: 21_000n,
        gasPrice: 1n,
        to: RECIPIENT,
        value: 1n
      }
    });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({
      kind: 'signTransaction',
      account: { id: hardware.id, type: 'hardware' }
    });
    approval.approve('hardware-approval');
    await expect(transactionSignature).resolves.toBe('0xcccc');

    const providerSignature = service.provider.request({
      method: 'personal_sign',
      params: ['0x6869', hardware.address]
    });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({
      kind: 'signMessage',
      account: { id: hardware.id, type: 'hardware' }
    });
    approval.approve('hardware-approval');
    await expect(providerSignature).resolves.toBe('0xaaaa');

    const sent = service.provider.request({
      method: 'eth_sendTransaction',
      params: [{ from: hardware.address, to: RECIPIENT, value: '0x1' }]
    });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({
      kind: 'signTransaction',
      account: { id: hardware.id, type: 'hardware' }
    });
    approval.approve('hardware-approval');
    await expect(sent).resolves.toBe(HASH);
    expect(chainCalls).toEqual([{ op: 'sendRawTransaction', serializedTransaction: '0xcccc' }]);
    expect(hardwareCalls.map((call) => call.op)).toEqual([
      'signMessage',
      'signTypedData',
      'signTransaction',
      'signMessage',
      'signTransaction'
    ]);
  });

  it('rejects hardware signing before approval when no hardware signer is configured', async () => {
    const approvalRequester = { request: vi.fn(async () => ({ approved: true as const })) };
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      approvalRequester
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const hardware = await service.accounts.addHardwareAccount({
      address: HARDWARE_ADDRESS,
      device: 'Ledger',
      path: "m/44'/60'/0'/0/0"
    });

    await expect(service.sign.signMessage({ accountId: hardware.id, message: 'cannot sign' }))
      .rejects.toMatchObject({ code: 'HARDWARE_SIGNER_NOT_CONFIGURED' });
    expect(approvalRequester.request).not.toHaveBeenCalled();
  });

  it('routes agent account signing through the injected signer and provider account list', async () => {
    const approval = createLocalApprovalController();
    const agentCalls: Record<string, unknown>[] = [];
    const agentSigner: WalletAgentSigner = {
      signMessage: vi.fn(async (input) => {
        agentCalls.push({ op: 'signMessage', account: input.account, message: input.message });
        return '0xdddd' as const;
      }),
      signTypedData: vi.fn(async (input) => {
        agentCalls.push({ op: 'signTypedData', account: input.account, primaryType: input.primaryType });
        return '0xeeee' as const;
      }) as WalletAgentSigner['signTypedData'],
      signTransaction: vi.fn(async (input) => {
        agentCalls.push({ op: 'signTransaction', account: input.account, transaction: input.transaction });
        return '0xffff' as const;
      }) as WalletAgentSigner['signTransaction']
    };
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      createId: (() => {
        let id = 0;
        return () => `account-${++id}`;
      })(),
      createApprovalId: () => 'agent-approval',
      approvalRequester: approval,
      agentSigner
    });
    const setup = await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const agent = await service.accounts.addAgentAccount({
      address: AGENT_ADDRESS,
      name: 'Policy Agent',
      agentId: 'agent-prod-1',
      policyId: 'daily-limit'
    });

    await expect(service.provider.request({ method: 'eth_accounts' })).resolves.toEqual([
      setup.account.address,
      agent.address
    ]);

    const messageSignature = service.sign.signMessage({ accountId: agent.id, message: 'agent hello' });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({
      id: 'agent-approval',
      kind: 'signMessage',
      account: { id: agent.id, type: 'agent' }
    });
    approval.approve('agent-approval');
    await expect(messageSignature).resolves.toBe('0xdddd');

    const typedSignature = service.sign.signTypedData({ accountId: agent.id, ...TYPED_DATA });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({ kind: 'signTypedData', account: { id: agent.id, type: 'agent' } });
    approval.approve('agent-approval');
    await expect(typedSignature).resolves.toBe('0xeeee');

    const transactionSignature = service.sign.signTransaction({
      accountId: agent.id,
      transaction: {
        type: 'legacy',
        chainId: 1,
        nonce: 1,
        gas: 21_000n,
        gasPrice: 1n,
        to: RECIPIENT,
        value: 1n
      }
    });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({ kind: 'signTransaction', account: { id: agent.id, type: 'agent' } });
    approval.approve('agent-approval');
    await expect(transactionSignature).resolves.toBe('0xffff');
    expect(agentCalls.map((call) => call.op)).toEqual(['signMessage', 'signTypedData', 'signTransaction']);
  });

  it('rejects agent signing before approval when no agent signer is configured', async () => {
    const approvalRequester = { request: vi.fn(async () => ({ approved: true as const })) };
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      approvalRequester
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const agent = await service.accounts.addAgentAccount({
      address: AGENT_ADDRESS,
      agentId: 'agent-prod-1'
    });

    await expect(service.sign.signMessage({ accountId: agent.id, message: 'cannot sign' }))
      .rejects.toMatchObject({ code: 'AGENT_SIGNER_NOT_CONFIGURED' });
    expect(approvalRequester.request).not.toHaveBeenCalled();
  });

  it('requests approval for signing and maps reject/timeout outcomes to stable error codes', async () => {
    vi.useFakeTimers();
    try {
      let now = 1_000_000;
      vi.setSystemTime(now);
      const approval = createLocalApprovalController({ now: () => now });
      const service = createWalletService({
        storage: new MemoryStorageAdapter(),
        crypto: createWebCryptoWalletCryptoAdapter(),
        kdfParams: TEST_KDF,
        now: () => now,
        createId: () => 'account-id',
        createApprovalId: () => 'approval-id',
        approvalRequester: approval,
        approvalTimeoutMs: 5_000
      });
      await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

      const approved = service.sign.signMessage({ message: 'approve me' });
      await flushMicrotasks();
      expect(approval.getCurrentRequest()).toMatchObject({
        id: 'approval-id',
        kind: 'signMessage',
        account: { id: 'account-id' }
      });
      approval.approve('approval-id');
      await expect(approved).resolves.toMatch(/^0x[a-f0-9]+$/i);

      const rejected = service.sign.signMessage({ message: 'reject me' });
      await flushMicrotasks();
      expect(approval.getCurrentRequest()?.id).toBe('approval-id');
      approval.reject('approval-id');
      await expect(rejected).rejects.toMatchObject({ code: 'USER_REJECTED' });

      const timedOut = service.sign.signMessage({ message: 'timeout me' });
      const timedOutExpectation = expect(timedOut).rejects.toMatchObject({ code: 'APPROVAL_TIMEOUT' });
      await flushMicrotasks();
      expect(approval.getCurrentRequest()?.id).toBe('approval-id');
      now += 5_001;
      vi.setSystemTime(now);
      await vi.advanceTimersByTimeAsync(5_001);
      await timedOutExpectation;
    } finally {
      vi.useRealTimers();
    }
  });

  it('adds transaction risk analysis to approval requests before signing', async () => {
    const approval = createLocalApprovalController();
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      createId: () => 'account-id',
      createApprovalId: () => 'risk-approval',
      approvalRequester: approval
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const approveData = `0x095ea7b3${abiAddress(RECIPIENT)}${abiUint((1n << 256n) - 1n)}` as const;

    const approveSignature = service.sign.signTransaction({
      transaction: {
        type: 'legacy',
        chainId: 1,
        nonce: 0,
        gas: 65_000n,
        gasPrice: 1n,
        to: TOKEN.address,
        value: 0n,
        data: approveData
      }
    });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({
      kind: 'signTransaction',
      payload: {
        risk: {
          level: 'high',
          kind: 'erc20Approve',
          contract: TOKEN.address,
          spender: RECIPIENT,
          unlimited: true
        }
      }
    });
    approval.approve('risk-approval');
    await expect(approveSignature).resolves.toMatch(/^0x[a-f0-9]+$/i);

    const nativeSignature = service.sign.signTransaction({
      transaction: {
        type: 'legacy',
        chainId: 1,
        nonce: 1,
        gas: 21_000n,
        gasPrice: 1n,
        to: RECIPIENT,
        value: 42n
      }
    });
    await flushMicrotasks(10);
    expect(approval.getCurrentRequest()).toMatchObject({
      payload: {
        risk: {
          level: 'medium',
          kind: 'nativeTransfer',
          recipient: RECIPIENT,
          amount: '42'
        }
      }
    });
    approval.approve('risk-approval');
    await expect(nativeSignature).resolves.toMatch(/^0x[a-f0-9]+$/i);
  });

  it('lets host-provided transaction risk analyzer enrich approval payloads', async () => {
    const approval = createLocalApprovalController();
    const analyzerCalls: Record<string, unknown>[] = [];
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      createId: () => 'account-id',
      createApprovalId: () => 'simulation-risk-approval',
      approvalRequester: approval,
      transactionRiskAnalyzer: async (input) => {
        analyzerCalls.push({
          account: input.account,
          chainId: input.chainId,
          localRisk: input.localRisk
        });
        return {
          ...input.localRisk,
          level: 'high',
          summary: 'Simulation detected balance drain',
          warnings: [...input.localRisk.warnings, 'Simulation shows a large outgoing balance change.']
        };
      }
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    const signature = service.sign.signTransaction({
      transaction: {
        type: 'legacy',
        chainId: 1,
        nonce: 0,
        gas: 21_000n,
        gasPrice: 1n,
        to: RECIPIENT,
        value: 42n
      }
    });
    await flushMicrotasks(10);
    expect(analyzerCalls).toEqual([{
      account: expect.objectContaining({ id: 'account-id' }),
      chainId: 1,
      localRisk: expect.objectContaining({ kind: 'nativeTransfer', level: 'medium' })
    }]);
    expect(approval.getCurrentRequest()).toMatchObject({
      kind: 'signTransaction',
      payload: {
        risk: {
          level: 'high',
          summary: 'Simulation detected balance drain',
          warnings: expect.arrayContaining(['Simulation shows a large outgoing balance change.'])
        }
      }
    });
    approval.approve('simulation-risk-approval');
    await expect(signature).resolves.toMatch(/^0x[a-f0-9]+$/i);
  });

  it('adds optional transaction simulation details to the existing approval risk payload', async () => {
    const approval = createLocalApprovalController();
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      createId: () => 'account-id',
      createApprovalId: () => 'simulation-approval',
      approvalRequester: approval,
      transactionSimulator: createStaticTransactionSimulator({
        status: 'ok',
        summary: 'Simulation shows one native outgoing balance change.',
        balanceChanges: [{
          address: RECIPIENT,
          asset: 'native',
          direction: 'out',
          amount: '42',
          symbol: 'ETH'
        }],
        warnings: ['Simulation should be reviewed before approving.']
      })
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    const signature = service.sign.signTransaction({
      transaction: {
        type: 'legacy',
        chainId: 1,
        nonce: 0,
        gas: 21_000n,
        gasPrice: 1n,
        to: RECIPIENT,
        value: 42n
      }
    });
    await flushMicrotasks(10);

    expect(approval.getCurrentRequest()).toMatchObject({
      id: 'simulation-approval',
      kind: 'signTransaction',
      payload: {
        risk: {
          kind: 'nativeTransfer',
          simulation: {
            status: 'ok',
            summary: 'Simulation shows one native outgoing balance change.'
          },
          warnings: expect.arrayContaining(['Simulation should be reviewed before approving.'])
        }
      }
    });
    approval.approve('simulation-approval');
    await expect(signature).resolves.toMatch(/^0x[a-f0-9]+$/i);
  });

  it('applies optional policy engine decisions before approval without changing default approval flow', async () => {
    const approvalRequester = { request: vi.fn(async () => ({ approved: true as const })) };
    const service = createWalletService({
      storage: new MemoryStorageAdapter(),
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      createId: () => 'account-id',
      approvalRequester,
      policyEngine: createLocalPolicyEngine({
        rules: [{
          id: 'deny-evil-origin',
          effect: 'deny',
          actions: ['signMessage'],
          origins: ['https://evil.example'],
          description: 'Blocked origin'
        }]
      })
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    await expect(service.sign.signMessage({
      message: 'blocked',
      context: { origin: 'https://evil.example' }
    })).rejects.toMatchObject({ code: 'POLICY_VIOLATION' });
    expect(approvalRequester.request).not.toHaveBeenCalled();

    await expect(service.sign.signMessage({
      message: 'allowed',
      context: { origin: 'https://trusted.example' }
    })).resolves.toMatch(/^0x[a-f0-9]+$/i);
    expect(approvalRequester.request).toHaveBeenCalledTimes(1);
  });

  it('applies login lockout without running more unlock attempts during lockout', async () => {
    let now = 1_000_000;
    const storage = new MemoryStorageAdapter();
    const guard = new LoginGuard({ now: () => now, baseLockMs: 30_000, maxLockMs: 900_000 });
    const service = createWalletService({
      storage,
      crypto: createWebCryptoWalletCryptoAdapter(),
      kdfParams: TEST_KDF,
      now: () => now,
      createId: () => 'account-id',
      loginGuard: guard
    });
    await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    await service.auth.lock();

    for (let i = 0; i < 5; i += 1) {
      await expect(service.auth.unlock({ password: 'wrong-password' })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    }
    await expect(service.auth.unlock({ password: 'wrong-password' })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(service.auth.unlock({ password: PASSWORD })).rejects.toMatchObject({ code: 'LOCKED_OUT' });

    now += 30_001;
    await expect(service.auth.unlock({ password: PASSWORD })).resolves.toEqual({ ok: true });
  });

  it('auto locks after inactivity', async () => {
    vi.useFakeTimers();
    try {
      const service = createWalletService({
        storage: new MemoryStorageAdapter(),
        crypto: createWebCryptoWalletCryptoAdapter(),
        kdfParams: TEST_KDF,
        createId: () => 'account-id',
        autoLockMinutes: 1
      });
      const events: WalletServiceEvent[] = [];
      service.events.subscribe((event) => {
        events.push(event);
      });
      await service.auth.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
      expect(await service.auth.isUnlocked()).toBe(true);
      events.length = 0;
      await vi.advanceTimersByTimeAsync(60_001);
      expect(await service.auth.isUnlocked()).toBe(false);
      expect(events.map((event) => event.type)).toContain('locked');
    } finally {
      vi.useRealTimers();
    }
  });
});
