import { describe, expect, it } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { WalletError, type KdfParams, type VaultFileV2, type WalletActivityRecord } from '@hd-wallet/shared';
import { createWebCryptoWalletCryptoAdapter } from './crypto/webcrypto';
import { deriveEvmAccount } from './hd';
import { MemoryStorageAdapter } from './storage';
import { WalletVault } from './vault';

const TEST_KDF: KdfParams = { name: 'scrypt', N: 1024, r: 8, p: 1, dkLen: 32 };
const PASSWORD = 'password-123';
const MNEMONIC = 'test test test test test test test test test test test junk';
const PRIVATE_KEY = '0x59c6995e998f97a5a0044966f094538e2dcc389d920d0c06fe9c2e4f4f81a292' as const;
const MESSAGE = 'hello wallet signer';
const TYPED_DATA = {
  domain: { name: 'HD Wallet Service Kit', version: '1', chainId: 1 },
  primaryType: 'Mail',
  types: {
    Mail: [{ name: 'contents', type: 'string' }]
  },
  message: { contents: 'typed hello' }
} as const;
const TRANSACTION = {
  chainId: 1,
  gas: 21_000n,
  maxFeePerGas: 1n,
  maxPriorityFeePerGas: 1n,
  nonce: 0,
  to: deriveEvmAccount(MNEMONIC, 1).address,
  type: 'eip1559',
  value: 0n
} as const;

function createVault(storage = new MemoryStorageAdapter()) {
  let id = 0;
  return new WalletVault({
    storage,
    crypto: createWebCryptoWalletCryptoAdapter(),
    kdfParams: TEST_KDF,
    now: () => 1_700_000_000_000,
    createId: () => `account-${++id}`
  });
}

describe('WalletVault', () => {
  it('sets up a new encrypted vault and enforces backup gate', async () => {
    const storage = new MemoryStorageAdapter();
    const vault = createVault(storage);
    const result = await vault.setup({ password: PASSWORD, wordCount: 12 });

    expect(result.mnemonic.split(' ')).toHaveLength(12);
    expect(result.account).toMatchObject({ id: 'account-1', name: 'Account 1', type: 'hd' });
    expect(result.account).not.toHaveProperty('hdIndex');
    expect(result.account).not.toHaveProperty('path');
    expect(vault.peekMnemonicForBackup()).toBe(result.mnemonic);

    const raw = storage.snapshot().current ?? '';
    expect(raw).not.toContain(result.mnemonic);
    expect(raw).not.toContain('privateKey');

    await vault.confirmBackup();
    expect(vault.isBackedUp()).toBe(true);
    expect(() => vault.peekMnemonicForBackup()).toThrowError(expect.objectContaining({ code: 'ALREADY_BACKED_UP' }));
  });

  it('restores from mnemonic with backedUp=true and stable index 0 address', async () => {
    const vault = createVault();
    const result = await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    expect(result).not.toHaveProperty('mnemonic');
    expect(vault.isBackedUp()).toBe(true);
    expect(result.account.address).toBe(deriveEvmAccount(MNEMONIC, 0).address);
  });

  it('supports BIP39 passphrase without leaking it to public accounts or raw vault JSON', async () => {
    const storage = new MemoryStorageAdapter();
    const vault = createVault(storage);
    const result = await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC, passphrase: 'secret phrase' });

    expect(result.account.address).toBe(deriveEvmAccount(MNEMONIC, 0, 'secret phrase').address);
    expect(result.account.address).not.toBe(deriveEvmAccount(MNEMONIC, 0).address);
    expect(result.account).not.toHaveProperty('passphrase');

    const raw = storage.snapshot().current ?? '';
    expect(raw).not.toContain('secret phrase');
    expect(JSON.parse(raw).mnemonicMeta).toMatchObject({ hasPassphrase: true });

    vault.lock();
    await vault.unlock(PASSWORD);
    expect(vault.selectedAccount()?.address).toBe(result.account.address);
    const exported = await vault.exportPrivateKey({ accountId: result.account.id, password: PASSWORD });
    expect(exported).toBe(deriveEvmAccount(MNEMONIC, 0, 'secret phrase').privateKey);
  });

  it('locks, unlocks, creates HD accounts, and repairs selected/next index', async () => {
    const storage = new MemoryStorageAdapter();
    const vault = createVault(storage);
    await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const second = await vault.createHdAccount();
    expect(second.address).toBe(deriveEvmAccount(MNEMONIC, 1).address);

    const parsed = JSON.parse(storage.snapshot().current ?? '') as VaultFileV2;
    parsed.selectedAccountId = 'missing-account';
    parsed.derivation.nextAddressIndex = 0;
    storage.overwriteCurrent(JSON.stringify(parsed));

    vault.lock();
    await vault.unlock(PASSWORD);
    expect(vault.selectedAccount()?.id).toBe('account-1');
    const third = await vault.createHdAccount();
    expect(third.address).toBe(deriveEvmAccount(MNEMONIC, 2).address);
  });

  it('verifies the stored password without unlocking the vault', async () => {
    const vault = createVault();
    await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    vault.lock();

    await expect(vault.verifyStoredPassword('wrong-password')).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(vault.verifyStoredPassword(PASSWORD)).resolves.toBeUndefined();
    expect(vault.isUnlocked()).toBe(false);
  });

  it('changes password by re-encrypting current and backup vault slots', async () => {
    const storage = new MemoryStorageAdapter();
    const vault = createVault(storage);
    const setup = await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const imported = await vault.importPrivateKey({ privateKey: PRIVATE_KEY, name: 'Ops key' });
    const activity: WalletActivityRecord = {
      id: 'activity-1',
      kind: 'signMessage',
      status: 'signed',
      account: setup.account,
      createdAt: 1_700_000_000_123,
      summary: 'Signed message'
    };
    await vault.recordActivity(activity);

    const before = JSON.parse(storage.snapshot().current ?? '') as VaultFileV2;
    await vault.changePassword({ currentPassword: PASSWORD, newPassword: 'new-password-123' });
    const snapshot = storage.snapshot();
    const after = JSON.parse(snapshot.current ?? '') as VaultFileV2;

    expect(after.salt).not.toBe(before.salt);
    expect(after.profileSalt).not.toBe(before.profileSalt);
    expect(snapshot.backup).toBe(snapshot.current);
    expect(snapshot.current).not.toContain(MNEMONIC);
    expect(snapshot.current).not.toContain(PRIVATE_KEY);

    await expect(vault.exportPrivateKey({ accountId: imported.id, password: PASSWORD })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(vault.exportPrivateKey({ accountId: imported.id, password: 'new-password-123' })).resolves.toBe(PRIVATE_KEY);
    await expect(vault.listActivity()).resolves.toEqual([activity]);

    vault.lock();
    await expect(vault.unlock(PASSWORD)).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(vault.unlock('new-password-123')).resolves.toBeUndefined();
    expect(vault.selectedAccount()?.address).toBe(imported.address);
  });

  it('previews HD discovery candidates and can create a specific recovered HD index', async () => {
    const vault = createVault();
    await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    expect(vault.nextHdAddressIndex()).toBe(1);
    const preview = vault.previewHdAccounts({ count: 3 });
    expect(preview).toEqual([
      {
        hdIndex: 1,
        path: "m/44'/60'/0'/0/1",
        address: deriveEvmAccount(MNEMONIC, 1).address,
        alreadyAdded: false
      },
      {
        hdIndex: 2,
        path: "m/44'/60'/0'/0/2",
        address: deriveEvmAccount(MNEMONIC, 2).address,
        alreadyAdded: false
      },
      {
        hdIndex: 3,
        path: "m/44'/60'/0'/0/3",
        address: deriveEvmAccount(MNEMONIC, 3).address,
        alreadyAdded: false
      }
    ]);

    const recovered = await vault.createHdAccount({ hdIndex: 3 });
    expect(recovered.address).toBe(deriveEvmAccount(MNEMONIC, 3).address);
    expect(vault.nextHdAddressIndex()).toBe(4);

    const followUpPreview = vault.previewHdAccounts({ startIndex: 3, count: 1 });
    expect(followUpPreview[0]).toMatchObject({
      hdIndex: 3,
      alreadyAdded: true
    });
  });

  it('imports, exports, hides, and removes accounts with fresh password checks', async () => {
    const vault = createVault();
    await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const hd = vault.selectedAccount();
    expect(hd).not.toBeNull();

    const imported = await vault.importPrivateKey({ privateKey: PRIVATE_KEY, name: 'Ops key' });
    await expect(vault.importPrivateKey({ privateKey: PRIVATE_KEY })).rejects.toMatchObject({ code: 'ACCOUNT_EXISTS' });
    await expect(vault.exportPrivateKey({ accountId: imported.id, password: 'wrong-password' })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(vault.exportPrivateKey({ accountId: imported.id, password: PASSWORD })).resolves.toBe(PRIVATE_KEY);

    await vault.hideAccount({ accountId: hd!.id, hidden: true });
    expect(await vault.listAccounts()).toHaveLength(1);
    expect(await vault.listAccounts({ includeHidden: true })).toHaveLength(2);
    await expect(vault.removeImportedAccount({ accountId: hd!.id, password: PASSWORD })).rejects.toMatchObject({ code: 'CANNOT_REMOVE_HD' });
    await expect(vault.removeImportedAccount({ accountId: imported.id, password: 'wrong-password' })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await vault.removeImportedAccount({ accountId: imported.id, password: PASSWORD });
    expect(await vault.listAccounts({ includeHidden: true })).toHaveLength(1);
  });

  it('adds watch-only accounts for public tracking without signing or private-key export', async () => {
    const vault = createVault();
    await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const watch = await vault.addWatchAccount({ address: deriveEvmAccount(MNEMONIC, 5).address, name: 'Watch treasury' });

    expect(watch).toMatchObject({ type: 'watch', name: 'Watch treasury' });
    expect(vault.selectedAccount()).toMatchObject({ id: watch.id });
    await expect(vault.signMessage({ message: MESSAGE })).rejects.toMatchObject({ code: 'NO_PRIVATE_KEY' });
    await expect(vault.exportPrivateKey({ accountId: watch.id, password: PASSWORD })).rejects.toMatchObject({ code: 'NO_PRIVATE_KEY' });
    await expect(vault.removeImportedAccount({ accountId: watch.id, password: PASSWORD })).rejects.toMatchObject({ code: 'NO_PRIVATE_KEY' });

    await vault.removeWatchAccount({ accountId: watch.id });
    expect(await vault.listAccounts({ includeHidden: true })).toHaveLength(1);
  });

  it('adds hardware accounts without storing signer material in the vault', async () => {
    const storage = new MemoryStorageAdapter();
    const vault = createVault(storage);
    await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const hardware = await vault.addHardwareAccount({
      address: deriveEvmAccount(MNEMONIC, 6).address,
      name: 'Ledger 1',
      device: 'Ledger',
      path: "m/44'/60'/0'/0/6",
      xpub: 'xpub-placeholder'
    });

    expect(hardware).toMatchObject({ type: 'hardware', name: 'Ledger 1' });
    expect(hardware).not.toHaveProperty('xpub');
    expect(vault.selectedAccount()).toMatchObject({ id: hardware.id });
    await expect(vault.signMessage({ message: MESSAGE })).rejects.toMatchObject({ code: 'NO_PRIVATE_KEY' });
    await expect(vault.exportPrivateKey({ accountId: hardware.id, password: PASSWORD })).rejects.toMatchObject({ code: 'NO_PRIVATE_KEY' });

    const raw = storage.snapshot().current ?? '';
    expect(raw).toContain('"type": "hardware"');
    expect(raw).not.toContain('privateKey');
    await vault.removeHardwareAccount({ accountId: hardware.id });
    expect(await vault.listAccounts({ includeHidden: true })).toHaveLength(1);
  });

  it('adds agent accounts without storing signer material in the vault', async () => {
    const storage = new MemoryStorageAdapter();
    const vault = createVault(storage);
    await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const agent = await vault.addAgentAccount({
      address: deriveEvmAccount(MNEMONIC, 7).address,
      name: 'Policy Agent',
      agentId: 'agent-prod-1',
      policyId: 'daily-limit'
    });

    expect(agent).toMatchObject({ type: 'agent', name: 'Policy Agent' });
    expect(agent).not.toHaveProperty('policyId');
    expect(vault.selectedAccount()).toMatchObject({ id: agent.id });
    await expect(vault.signMessage({ message: MESSAGE })).rejects.toMatchObject({ code: 'NO_PRIVATE_KEY' });
    await expect(vault.exportPrivateKey({ accountId: agent.id, password: PASSWORD })).rejects.toMatchObject({ code: 'NO_PRIVATE_KEY' });

    const raw = storage.snapshot().current ?? '';
    expect(raw).toContain('"type": "agent"');
    expect(raw).not.toContain('privateKey');
    await vault.removeAgentAccount({ accountId: agent.id });
    expect(await vault.listAccounts({ includeHidden: true })).toHaveLength(1);
  });

  it('stores activity history encrypted with profile key and restores it after unlock', async () => {
    const storage = new MemoryStorageAdapter();
    const vault = createVault(storage);
    const setup = await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    const activity: WalletActivityRecord = {
      id: 'activity-1',
      kind: 'transferNative',
      status: 'submitted',
      account: setup.account,
      createdAt: 1_700_000_000_123,
      chainId: 1,
      hash: '0x1111111111111111111111111111111111111111111111111111111111111111',
      summary: 'Submitted native transaction',
      transaction: {
        to: TRANSACTION.to,
        value: '42',
        nonce: 7
      }
    };

    await vault.recordActivity(activity);
    await expect(vault.listActivity()).resolves.toEqual([activity]);

    const raw = storage.snapshot().current ?? '';
    expect(raw).toContain('"activity"');
    expect(raw).not.toContain(activity.summary);
    expect(raw).not.toContain(activity.hash!);

    vault.lock();
    await vault.unlock(PASSWORD);
    await expect(vault.listActivity({ chainId: 1, limit: 1 })).resolves.toEqual([activity]);
    await vault.clearActivity({ accountId: setup.account.id });
    await expect(vault.listActivity()).resolves.toEqual([]);
  });

  it('signs message, typed data, and transactions for selected or explicit accounts', async () => {
    const vault = createVault();
    await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    const hdSigner = privateKeyToAccount(deriveEvmAccount(MNEMONIC, 0).privateKey);
    await expect(vault.signMessage({ message: MESSAGE })).resolves.toBe(await hdSigner.signMessage({ message: MESSAGE }));
    await expect(vault.signTransaction({ transaction: TRANSACTION })).resolves.toBe(await hdSigner.signTransaction(TRANSACTION));

    const imported = await vault.importPrivateKey({ privateKey: PRIVATE_KEY, name: 'Ops key' });
    const importedSigner = privateKeyToAccount(PRIVATE_KEY);
    await expect(vault.signTypedData({ accountId: imported.id, ...TYPED_DATA })).resolves.toBe(
      await importedSigner.signTypedData(TYPED_DATA)
    );

    vault.lock();
    await expect(vault.signMessage({ message: MESSAGE })).rejects.toMatchObject({ code: 'LOCKED' });
  });

  it('rejects wrong password on unlock and unsupported vault schema', async () => {
    const storage = new MemoryStorageAdapter();
    const vault = createVault(storage);
    await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    vault.lock();
    await expect(vault.unlock('wrong-password')).rejects.toMatchObject({ code: 'BAD_PASSWORD' });

    storage.overwriteCurrent(JSON.stringify({ version: 99 }));
    await expect(vault.unlock(PASSWORD)).rejects.toMatchObject({ code: 'UNSUPPORTED_VAULT' });
  });

  it('migrates legacy-shaped v2 vaults during unlock and persists current schema', async () => {
    const storage = new MemoryStorageAdapter();
    const vault = createVault(storage);
    await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    await vault.createHdAccount();

    const current = JSON.parse(storage.snapshot().current ?? '') as VaultFileV2;
    const legacy = {
      version: 2,
      salt: current.salt,
      profileSalt: current.profileSalt,
      verifier: { iv: current.verifier.iv, ct: current.verifier.ct, tag: current.verifier.tag },
      mnemonic: { iv: current.mnemonic.iv, ct: current.mnemonic.ct, tag: current.mnemonic.tag },
      scryptN: current.kdf.N,
      hdBackedUp: current.mnemonicMeta.backedUp,
      nextHdIndex: current.derivation.nextAddressIndex,
      selected: current.selectedAccountId,
      accounts: current.accounts.map((account) => {
        const { createdAt, ...rest } = account;
        if (rest.type === 'imported') {
          return {
            ...rest,
            key: { iv: rest.key.iv, ct: rest.key.ct, tag: rest.key.tag }
          };
        }
        return rest;
      })
    };
    storage.overwriteCurrent(JSON.stringify(legacy));

    vault.lock();
    await vault.unlock(PASSWORD);
    expect(await vault.listAccounts({ includeHidden: true })).toHaveLength(2);
    const persisted = JSON.parse(storage.snapshot().current ?? '') as Record<string, unknown>;
    expect(persisted).toHaveProperty('kdf');
    expect(persisted).toHaveProperty('mnemonicMeta');
    expect(persisted).toHaveProperty('derivation');
    expect(persisted).not.toHaveProperty('nextHdIndex');
    expect((persisted.verifier as Record<string, unknown>).alg).toBe('aes-256-gcm');
  });

  it('recovers from backup when current vault JSON is truncated', async () => {
    const storage = new MemoryStorageAdapter();
    const vault = createVault(storage);
    await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    await vault.createHdAccount();
    const validCurrent = storage.snapshot().current;
    expect(validCurrent).toBeTruthy();

    storage.overwriteBackup(validCurrent);
    storage.overwriteCurrent('{ truncated');
    vault.lock();

    await vault.unlock(PASSWORD);
    expect(await vault.listAccounts({ includeHidden: true })).toHaveLength(2);
    expect(JSON.parse(storage.snapshot().current ?? '')).toEqual(JSON.parse(validCurrent ?? ''));
    expect(JSON.parse(storage.snapshot().backup ?? '')).toEqual(JSON.parse(validCurrent ?? ''));
  });

  it('recovers from backup when current encrypted mnemonic is tampered', async () => {
    const storage = new MemoryStorageAdapter();
    const vault = createVault(storage);
    await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });
    await vault.createHdAccount();
    const validCurrent = storage.snapshot().current ?? '';
    storage.overwriteBackup(validCurrent);

    const tampered = JSON.parse(validCurrent) as VaultFileV2;
    tampered.mnemonic.tag = tampered.mnemonic.tag.replace(/.$/, tampered.mnemonic.tag.endsWith('0') ? '1' : '0');
    storage.overwriteCurrent(JSON.stringify(tampered));
    vault.lock();

    await vault.unlock(PASSWORD);
    expect(await vault.listAccounts({ includeHidden: true })).toHaveLength(2);
    expect(JSON.parse(storage.snapshot().current ?? '')).toEqual(JSON.parse(validCurrent ?? ''));
    expect(JSON.parse(storage.snapshot().backup ?? '')).toEqual(JSON.parse(validCurrent ?? ''));
  });

  it('rejects selected-account signing when no account is selected', async () => {
    const vault = createVault();
    const setup = await vault.setupFromMnemonic({ password: PASSWORD, mnemonic: MNEMONIC });

    await vault.hideAccount({ accountId: setup.account.id, hidden: true });
    await expect(vault.signMessage({ message: MESSAGE })).rejects.toMatchObject({ code: 'NO_SELECTED_ACCOUNT' });
  });
});
