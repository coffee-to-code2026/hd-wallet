import type { Hex, SignableMessage, TransactionSerializable, TypedData, TypedDataDefinition } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { nanoid } from 'nanoid';
import {
  migrateVaultFile,
  WalletError,
  type AgentAccount,
  type HardwareAccount,
  type HdAccount,
  type ImportedAccount,
  type KdfParams,
  type PublicAccount,
  type SetupFromMnemonicResult,
  type SetupResult,
  type StoredAccount,
  type VaultFileV2,
  type WalletActivityListInput,
  type WalletActivityRecord,
  type WatchAccount,
  type WordCount
} from '@hd-wallet/shared';
import { addressKey, normalizeAddress, normalizePrivateKey, privateKeyAddress } from './account';
import { bytesToHex, hexToBytes } from './crypto/bytes';
import { DEFAULT_KDF, type WalletCryptoAdapter } from './crypto/types';
import { createWebCryptoWalletCryptoAdapter } from './crypto/webcrypto';
import { deriveEvmAccount, evmPathForIndex, generateMnemonic, mnemonicWordCount, normalizeMnemonic, assertValidMnemonic } from './hd';
import type { VaultStorageAdapter } from './storage';

export const VERIFIER_PLAINTEXT = 'wallet-ok-v1';

export type WalletVaultOptions = {
  storage: VaultStorageAdapter;
  crypto?: WalletCryptoAdapter;
  kdfParams?: KdfParams;
  now?: () => number;
  createId?: () => string;
};

type RuntimeSigner = ReturnType<typeof privateKeyToAccount>;
type VaultCandidateSource = 'current' | 'backup';
type VaultCandidate = {
  source: VaultCandidateSource;
  file: VaultFileV2;
  migrated: boolean;
};
type LoadedVaultState = {
  source: VaultCandidateSource;
  file: VaultFileV2;
  dkey: Uint8Array;
  pkey: Uint8Array;
  mnemonic: string;
  mnemonicPassphrase: string;
  signers: Map<string, RuntimeSigner>;
};

type HdAccountPreview = {
  hdIndex: number;
  path: string;
  address: `0x${string}`;
  alreadyAdded: boolean;
};

function publicAccount(account: StoredAccount): PublicAccount {
  return {
    id: account.id,
    name: account.name,
    address: account.address,
    type: account.type,
    ...(account.hidden ? { hidden: true } : {})
  };
}

function normalizeAccountName(input: string | undefined, fallback: string): string {
  const value = input?.trim() || fallback;
  return value.slice(0, 40);
}

function assertPasswordPolicy(password: string): void {
  if (typeof password !== 'string' || password.length < 8 || password.trim().length === 0) {
    throw new WalletError('INVALID_PASSWORD', 'Password must be at least 8 characters');
  }
}

export class WalletVault {
  private readonly storage: VaultStorageAdapter;
  private readonly crypto: WalletCryptoAdapter;
  private readonly defaultKdf: KdfParams;
  private readonly now: () => number;
  private readonly createId: () => string;
  private setupInProgress = false;

  private file: VaultFileV2 | null = null;
  private dkey: Uint8Array | null = null;
  private pkey: Uint8Array | null = null;
  private mnemonic: string | null = null;
  private mnemonicPassphrase = '';
  private signers = new Map<string, RuntimeSigner>();

  constructor(options: WalletVaultOptions) {
    this.storage = options.storage;
    this.crypto = options.crypto ?? createWebCryptoWalletCryptoAdapter();
    this.defaultKdf = options.kdfParams ?? DEFAULT_KDF;
    this.now = options.now ?? (() => Date.now());
    this.createId = options.createId ?? (() => nanoid());
  }

  async isInitialized(): Promise<boolean> {
    return this.storage.exists();
  }

  isUnlocked(): boolean {
    return this.file !== null && this.dkey !== null;
  }

  async setup(input: { password: string; wordCount?: WordCount; passphrase?: string }): Promise<SetupResult> {
    const { password, wordCount = 12, passphrase = '' } = input;
    assertPasswordPolicy(password);
    if (await this.storage.exists()) throw new WalletError('VAULT_EXISTS', 'Vault already exists');
    if (this.setupInProgress) throw new WalletError('VAULT_EXISTS', 'Vault setup already in progress');

    this.setupInProgress = true;
    try {
      const salt = this.crypto.randomBytes(16);
      const profileSalt = this.crypto.randomBytes(16);
      const dkey = await this.crypto.deriveKey(password, salt, this.defaultKdf);
      const pkey = await this.crypto.deriveKey(password, profileSalt, this.defaultKdf);
      const mnemonic = generateMnemonic(wordCount);
      const createdAt = this.now();

      this.file = {
        version: 2,
        kdf: this.defaultKdf,
        salt: bytesToHex(salt),
        profileSalt: bytesToHex(profileSalt),
        verifier: await this.crypto.encrypt(dkey, VERIFIER_PLAINTEXT),
        mnemonic: await this.crypto.encrypt(dkey, mnemonic),
        ...(passphrase ? { mnemonicPassphrase: await this.crypto.encrypt(dkey, passphrase) } : {}),
        activity: await this.crypto.encrypt(pkey, '[]'),
        mnemonicMeta: {
          wordCount,
          ...(passphrase ? { hasPassphrase: true } : {}),
          backedUp: false,
          createdAt
        },
        derivation: {
          standard: 'bip44',
          coinType: 60,
          accountIndex: 0,
          changeIndex: 0,
          nextAddressIndex: 0
        },
        accounts: [],
        selectedAccountId: null
      };
      this.dkey = dkey;
      this.pkey = pkey;
      this.mnemonic = mnemonic;
      this.mnemonicPassphrase = passphrase;

      const account = await this.createHdAccount({ name: 'Account 1' });
      return { mnemonic, account };
    } finally {
      this.setupInProgress = false;
    }
  }

  async setupFromMnemonic(input: { password: string; mnemonic: string; passphrase?: string }): Promise<SetupFromMnemonicResult> {
    const { password, passphrase = '' } = input;
    assertPasswordPolicy(password);
    const phrase = assertValidMnemonic(input.mnemonic);
    if (await this.storage.exists()) throw new WalletError('VAULT_EXISTS', 'Vault already exists');
    if (this.setupInProgress) throw new WalletError('VAULT_EXISTS', 'Vault setup already in progress');

    this.setupInProgress = true;
    try {
      deriveEvmAccount(phrase, 0, passphrase);
      const salt = this.crypto.randomBytes(16);
      const profileSalt = this.crypto.randomBytes(16);
      const dkey = await this.crypto.deriveKey(password, salt, this.defaultKdf);
      const pkey = await this.crypto.deriveKey(password, profileSalt, this.defaultKdf);
      const createdAt = this.now();

      this.file = {
        version: 2,
        kdf: this.defaultKdf,
        salt: bytesToHex(salt),
        profileSalt: bytesToHex(profileSalt),
        verifier: await this.crypto.encrypt(dkey, VERIFIER_PLAINTEXT),
        mnemonic: await this.crypto.encrypt(dkey, phrase),
        ...(passphrase ? { mnemonicPassphrase: await this.crypto.encrypt(dkey, passphrase) } : {}),
        activity: await this.crypto.encrypt(pkey, '[]'),
        mnemonicMeta: {
          wordCount: mnemonicWordCount(phrase),
          ...(passphrase ? { hasPassphrase: true } : {}),
          backedUp: true,
          createdAt
        },
        derivation: {
          standard: 'bip44',
          coinType: 60,
          accountIndex: 0,
          changeIndex: 0,
          nextAddressIndex: 0
        },
        accounts: [],
        selectedAccountId: null
      };
      this.dkey = dkey;
      this.pkey = pkey;
      this.mnemonic = phrase;
      this.mnemonicPassphrase = passphrase;

      const account = await this.createHdAccount({ name: 'Account 1' });
      return { account };
    } finally {
      this.setupInProgress = false;
    }
  }

  async unlock(password: string): Promise<void> {
    const candidates = await this.readVaultCandidates();
    let firstError: unknown = null;

    for (const candidate of candidates) {
      try {
        const loaded = await this.loadCandidate(password, candidate);
        this.file = loaded.file;
        this.dkey = loaded.dkey;
        this.pkey = loaded.pkey;
        this.mnemonic = loaded.mnemonic;
        this.mnemonicPassphrase = loaded.mnemonicPassphrase;
        this.signers = loaded.signers;

        const repaired = this.repairLoadedFile();
        if (loaded.source === 'backup') {
          await this.persistRecovered();
        } else if (repaired || candidate.migrated) {
          await this.persist();
        }
        return;
      } catch (error) {
        this.lock();
        firstError ??= error;
      }
    }

    throw firstError instanceof WalletError ? firstError : new WalletError('VAULT_CORRUPTED', 'Unable to unlock vault', { cause: firstError });
  }

  lock(): void {
    this.file = null;
    this.dkey = null;
    this.pkey = null;
    this.mnemonic = null;
    this.mnemonicPassphrase = '';
    this.signers.clear();
  }

  async confirmBackup(): Promise<void> {
    const { file } = this.requireUnlocked();
    file.mnemonicMeta.backedUp = true;
    await this.persist();
  }

  isBackedUp(): boolean {
    return this.file?.mnemonicMeta.backedUp ?? false;
  }

  async verifyPassword(password: string): Promise<void> {
    await this.deriveAndVerifyFreshDkey(password);
  }

  async verifyStoredPassword(password: string): Promise<void> {
    assertPasswordPolicy(password);
    if (this.isUnlocked()) {
      await this.deriveAndVerifyFreshDkey(password);
      return;
    }

    const candidates = await this.readVaultCandidates();
    let firstError: unknown = null;
    for (const candidate of candidates) {
      try {
        const dkey = await this.crypto.deriveKey(password, hexToBytes(candidate.file.salt), candidate.file.kdf);
        await this.verifyDkey(dkey, candidate.file);
        return;
      } catch (error) {
        firstError ??= error;
      }
    }
    throw firstError instanceof WalletError ? firstError : new WalletError('BAD_PASSWORD', 'Password is incorrect', { cause: firstError });
  }

  async changePassword(input: { currentPassword: string; newPassword: string }): Promise<void> {
    assertPasswordPolicy(input.newPassword);
    const { file } = this.requireUnlocked();
    if (!this.storage.writeRecovered) {
      throw new WalletError('BAD_REQUEST', 'Storage adapter must overwrite current and backup slots for password changes');
    }

    const currentDkey = await this.deriveAndVerifyFreshDkey(input.currentPassword);
    const currentPkey = await this.crypto.deriveKey(input.currentPassword, hexToBytes(file.profileSalt), file.kdf);

    let mnemonic: string;
    let mnemonicPassphrase = '';
    let activityPlaintext: string | undefined;
    const importedPrivateKeys = new Map<string, `0x${string}`>();

    try {
      mnemonic = normalizeMnemonic(await this.crypto.decrypt(currentDkey, file.mnemonic));
      if (file.mnemonicPassphrase) {
        mnemonicPassphrase = await this.crypto.decrypt(currentDkey, file.mnemonicPassphrase);
      }
      if (file.activity) {
        activityPlaintext = await this.crypto.decrypt(currentPkey, file.activity);
      }

      for (const account of file.accounts) {
        if (account.type === 'imported') {
          importedPrivateKeys.set(account.id, normalizePrivateKey(await this.crypto.decrypt(currentDkey, account.key)));
        }
      }
    } catch (error) {
      if (error instanceof WalletError) throw error;
      throw new WalletError('VAULT_CORRUPTED', 'Vault secrets cannot be re-encrypted', { cause: error });
    }

    const nextSalt = this.crypto.randomBytes(16);
    const nextProfileSalt = this.crypto.randomBytes(16);
    const nextKdf = this.defaultKdf;
    const nextDkey = await this.crypto.deriveKey(input.newPassword, nextSalt, nextKdf);
    const nextPkey = await this.crypto.deriveKey(input.newPassword, nextProfileSalt, nextKdf);
    const nextAccounts = await Promise.all(file.accounts.map(async (account): Promise<StoredAccount> => {
      if (account.type !== 'imported') return { ...account };
      const privateKey = importedPrivateKeys.get(account.id);
      if (!privateKey) throw new WalletError('VAULT_CORRUPTED', 'Imported account key is missing during password change');
      return {
        ...account,
        key: await this.crypto.encrypt(nextDkey, privateKey)
      };
    }));

    const nextFile: VaultFileV2 = {
      ...file,
      kdf: nextKdf,
      salt: bytesToHex(nextSalt),
      profileSalt: bytesToHex(nextProfileSalt),
      verifier: await this.crypto.encrypt(nextDkey, VERIFIER_PLAINTEXT),
      mnemonic: await this.crypto.encrypt(nextDkey, mnemonic),
      ...(mnemonicPassphrase
        ? { mnemonicPassphrase: await this.crypto.encrypt(nextDkey, mnemonicPassphrase) }
        : { mnemonicPassphrase: undefined }),
      ...(activityPlaintext !== undefined ? { activity: await this.crypto.encrypt(nextPkey, activityPlaintext) } : {}),
      accounts: nextAccounts
    };

    await this.storage.writeRecovered(JSON.stringify(nextFile, null, 2));

    this.file = nextFile;
    this.dkey = nextDkey;
    this.pkey = nextPkey;
    this.mnemonic = mnemonic;
    this.mnemonicPassphrase = mnemonicPassphrase;
  }

  peekMnemonicForBackup(): string {
    const { file } = this.requireUnlocked();
    if (file.mnemonicMeta.backedUp) throw new WalletError('ALREADY_BACKED_UP', 'Recovery phrase already backed up');
    if (!this.mnemonic) throw new WalletError('NO_HD_SEED', 'No mnemonic in memory');
    return this.mnemonic;
  }

  nextHdAddressIndex(): number {
    const { file } = this.requireUnlocked();
    return file.derivation.nextAddressIndex;
  }

  previewHdAccounts(input: { startIndex?: number; count: number }): HdAccountPreview[] {
    const { count } = input;
    if (!Number.isInteger(count) || count <= 0) {
      throw new WalletError('BAD_ADDRESS', 'Preview count must be a positive integer');
    }
    if (!this.mnemonic) throw new WalletError('NO_HD_SEED', 'No HD seed in memory');

    const startIndex = input.startIndex ?? this.nextHdAddressIndex();
    if (!Number.isInteger(startIndex) || startIndex < 0) {
      throw new WalletError('BAD_ADDRESS', 'Invalid HD index');
    }

    const { file } = this.requireUnlocked();
    return Array.from({ length: count }, (_, offset) => {
      const hdIndex = startIndex + offset;
      const derived = deriveEvmAccount(this.mnemonic!, hdIndex, this.mnemonicPassphrase);
      return {
        hdIndex,
        path: derived.path,
        address: derived.address,
        alreadyAdded: file.accounts.some((account) => account.address.toLowerCase() === derived.address.toLowerCase())
      };
    });
  }

  async listActivity(input?: WalletActivityListInput): Promise<WalletActivityRecord[]> {
    const records = await this.readActivityRecords();
    const filtered = records
      .filter((record) => !input?.accountId || record.account.id === input.accountId)
      .filter((record) => input?.chainId === undefined || record.chainId === input.chainId)
      .filter((record) => !input?.kind || record.kind === input.kind)
      .filter((record) => !input?.status || record.status === input.status)
      .sort((a, b) => b.createdAt - a.createdAt);
    const limit = input?.limit;
    if (limit === undefined) return filtered;
    if (!Number.isInteger(limit) || limit <= 0) {
      throw new WalletError('BAD_ADDRESS', 'Activity limit must be a positive integer');
    }
    return filtered.slice(0, limit);
  }

  async recordActivity(record: WalletActivityRecord): Promise<void> {
    const records = await this.readActivityRecords();
    records.push(record);
    await this.writeActivityRecords(records.slice(-500));
  }

  async clearActivity(input?: { accountId?: string; chainId?: number }): Promise<void> {
    if (!input?.accountId && input?.chainId === undefined) {
      await this.writeActivityRecords([]);
      return;
    }
    const records = await this.readActivityRecords();
    await this.writeActivityRecords(records.filter((record) => {
      if (input.accountId && record.account.id !== input.accountId) return true;
      if (input.chainId !== undefined && record.chainId !== input.chainId) return true;
      return false;
    }));
  }

  async createHdAccount(input?: { name?: string; hdIndex?: number }): Promise<PublicAccount> {
    const { file } = this.requireUnlocked();
    if (!this.mnemonic) throw new WalletError('NO_HD_SEED', 'No HD seed in memory');
    const hdIndex = input?.hdIndex ?? file.derivation.nextAddressIndex;
    if (!Number.isInteger(hdIndex) || hdIndex < 0) {
      throw new WalletError('BAD_ADDRESS', 'Invalid HD index');
    }
    const derived = deriveEvmAccount(this.mnemonic, hdIndex, this.mnemonicPassphrase);
    this.assertNoDuplicateAddress(derived.address);

    const stored: HdAccount = {
      id: this.createId(),
      name: normalizeAccountName(input?.name, input?.hdIndex !== undefined ? `Account ${hdIndex + 1}` : `Account ${file.accounts.length + 1}`),
      address: derived.address,
      type: 'hd',
      hdIndex,
      path: derived.path,
      createdAt: this.now()
    };
    file.derivation.nextAddressIndex = Math.max(file.derivation.nextAddressIndex, hdIndex + 1);
    const signer = privateKeyToAccount(derived.privateKey);
    return this.finishAdd(stored, signer);
  }

  async importPrivateKey(input: { privateKey: string; name?: string }): Promise<PublicAccount> {
    const { dkey, file } = this.requireUnlocked();
    const privateKey = normalizePrivateKey(input.privateKey);
    const address = privateKeyAddress(privateKey);
    this.assertNoDuplicateAddress(address);
    const stored: ImportedAccount = {
      id: this.createId(),
      name: normalizeAccountName(input.name, `Account ${file.accounts.length + 1}`),
      address,
      type: 'imported',
      key: await this.crypto.encrypt(dkey, privateKey),
      createdAt: this.now()
    };
    return this.finishAdd(stored, privateKeyToAccount(privateKey));
  }

  async addWatchAccount(input: { address: `0x${string}`; name?: string }): Promise<PublicAccount> {
    const { file } = this.requireUnlocked();
    const address = normalizeAddress(input.address);
    this.assertNoDuplicateAddress(address);
    const stored: WatchAccount = {
      id: this.createId(),
      name: normalizeAccountName(input.name, `Account ${file.accounts.length + 1}`),
      address,
      type: 'watch',
      createdAt: this.now()
    };
    return this.finishAdd(stored);
  }

  async addHardwareAccount(input: { address: `0x${string}`; name?: string; device: string; path?: string; xpub?: string }): Promise<PublicAccount> {
    const { file } = this.requireUnlocked();
    const address = normalizeAddress(input.address);
    this.assertNoDuplicateAddress(address);
    const device = input.device.trim();
    if (!device) throw new WalletError('BAD_ADDRESS', 'Hardware device name cannot be empty');
    const stored: HardwareAccount = {
      id: this.createId(),
      name: normalizeAccountName(input.name, `Account ${file.accounts.length + 1}`),
      address,
      type: 'hardware',
      device: device.slice(0, 80),
      ...(input.path?.trim() ? { path: input.path.trim().slice(0, 120) } : {}),
      ...(input.xpub?.trim() ? { xpub: input.xpub.trim().slice(0, 240) } : {}),
      createdAt: this.now()
    };
    return this.finishAdd(stored);
  }

  async addAgentAccount(input: { address: `0x${string}`; name?: string; agentId: string; policyId?: string }): Promise<PublicAccount> {
    const { file } = this.requireUnlocked();
    const address = normalizeAddress(input.address);
    this.assertNoDuplicateAddress(address);
    const agentId = input.agentId.trim();
    if (!agentId) throw new WalletError('BAD_ADDRESS', 'Agent id cannot be empty');
    const stored: AgentAccount = {
      id: this.createId(),
      name: normalizeAccountName(input.name, `Account ${file.accounts.length + 1}`),
      address,
      type: 'agent',
      agentId: agentId.slice(0, 120),
      ...(input.policyId?.trim() ? { policyId: input.policyId.trim().slice(0, 120) } : {}),
      createdAt: this.now()
    };
    return this.finishAdd(stored);
  }

  async renameAccount(input: { accountId: string; name: string }): Promise<PublicAccount> {
    const account = this.findAccountOrThrow(input.accountId);
    const name = input.name.trim();
    if (!name) throw new WalletError('EMPTY_NAME', 'Account name cannot be empty');
    account.name = name.slice(0, 40);
    await this.persist();
    return publicAccount(account);
  }

  async hideAccount(input: { accountId: string; hidden: boolean }): Promise<PublicAccount> {
    const { file } = this.requireUnlocked();
    const account = this.findAccountOrThrow(input.accountId);
    account.hidden = input.hidden || undefined;
    if (input.hidden && file.selectedAccountId === account.id) {
      file.selectedAccountId = file.accounts.find((candidate) => !candidate.hidden && candidate.id !== account.id)?.id ?? null;
    }
    await this.persist();
    return publicAccount(account);
  }

  async removeImportedAccount(input: { accountId: string; password: string }): Promise<void> {
    const { file } = this.requireUnlocked();
    await this.deriveAndVerifyFreshDkey(input.password);
    const index = file.accounts.findIndex((account) => account.id === input.accountId);
    if (index < 0) throw new WalletError('NO_SUCH_ACCOUNT', 'Account not found');
    const account = file.accounts[index];
    if (account.type === 'hd') throw new WalletError('CANNOT_REMOVE_HD', 'HD accounts can only be hidden');
    if (account.type !== 'imported') throw new WalletError('NO_PRIVATE_KEY', 'Only imported accounts can be removed with this API');
    file.accounts.splice(index, 1);
    this.signers.delete(addressKey(account.address));
    if (file.selectedAccountId === account.id) {
      file.selectedAccountId = file.accounts.find((candidate) => !candidate.hidden)?.id ?? file.accounts[0]?.id ?? null;
    }
    await this.persist();
  }

  async removeWatchAccount(input: { accountId: string }): Promise<void> {
    const { file } = this.requireUnlocked();
    const index = file.accounts.findIndex((account) => account.id === input.accountId);
    if (index < 0) throw new WalletError('NO_SUCH_ACCOUNT', 'Account not found');
    const account = file.accounts[index];
    if (account.type !== 'watch') throw new WalletError('NO_PRIVATE_KEY', 'Only watch accounts can be removed without private key material');
    file.accounts.splice(index, 1);
    if (file.selectedAccountId === account.id) {
      file.selectedAccountId = file.accounts.find((candidate) => !candidate.hidden)?.id ?? file.accounts[0]?.id ?? null;
    }
    await this.persist();
  }

  async removeHardwareAccount(input: { accountId: string }): Promise<void> {
    const { file } = this.requireUnlocked();
    const index = file.accounts.findIndex((account) => account.id === input.accountId);
    if (index < 0) throw new WalletError('NO_SUCH_ACCOUNT', 'Account not found');
    const account = file.accounts[index];
    if (account.type !== 'hardware') throw new WalletError('NO_PRIVATE_KEY', 'Only hardware accounts can be removed with this API');
    file.accounts.splice(index, 1);
    if (file.selectedAccountId === account.id) {
      file.selectedAccountId = file.accounts.find((candidate) => !candidate.hidden)?.id ?? file.accounts[0]?.id ?? null;
    }
    await this.persist();
  }

  async removeAgentAccount(input: { accountId: string }): Promise<void> {
    const { file } = this.requireUnlocked();
    const index = file.accounts.findIndex((account) => account.id === input.accountId);
    if (index < 0) throw new WalletError('NO_SUCH_ACCOUNT', 'Account not found');
    const account = file.accounts[index];
    if (account.type !== 'agent') throw new WalletError('NO_PRIVATE_KEY', 'Only agent accounts can be removed with this API');
    file.accounts.splice(index, 1);
    if (file.selectedAccountId === account.id) {
      file.selectedAccountId = file.accounts.find((candidate) => !candidate.hidden)?.id ?? file.accounts[0]?.id ?? null;
    }
    await this.persist();
  }

  async exportPrivateKey(input: { accountId: string; password: string }): Promise<`0x${string}`> {
    const { file } = this.requireUnlocked();
    const dkey = await this.deriveAndVerifyFreshDkey(input.password);
    const account = file.accounts.find((candidate) => candidate.id === input.accountId);
    if (!account) throw new WalletError('NO_SUCH_ACCOUNT', 'Account not found');
    if (account.type === 'imported') {
      return normalizePrivateKey(await this.crypto.decrypt(dkey, account.key));
    }
    if (account.type === 'watch') throw new WalletError('NO_PRIVATE_KEY', 'Watch accounts do not have private keys');
    if (account.type === 'hardware') throw new WalletError('NO_PRIVATE_KEY', 'Hardware accounts do not expose private keys');
    if (account.type === 'agent') throw new WalletError('NO_PRIVATE_KEY', 'Agent accounts do not expose private keys');
    const mnemonic = await this.crypto.decrypt(dkey, file.mnemonic);
    const passphrase = file.mnemonicPassphrase ? await this.crypto.decrypt(dkey, file.mnemonicPassphrase) : '';
    return deriveEvmAccount(mnemonic, account.hdIndex, passphrase).privateKey;
  }

  async listAccounts(input?: { includeHidden?: boolean }): Promise<PublicAccount[]> {
    const { file } = this.requireUnlocked();
    return file.accounts
      .filter((account) => input?.includeHidden || !account.hidden)
      .map(publicAccount);
  }

  async selectAccount(input: { accountId: string }): Promise<PublicAccount> {
    const { file } = this.requireUnlocked();
    const account = this.findAccountOrThrow(input.accountId);
    file.selectedAccountId = account.id;
    await this.persist();
    return publicAccount(account);
  }

  selectedAccount(): PublicAccount | null {
    const { file } = this.requireUnlocked();
    if (!file.selectedAccountId) return null;
    const account = file.accounts.find((candidate) => candidate.id === file.selectedAccountId);
    return account ? publicAccount(account) : null;
  }

  signerForAccount(accountId: string): RuntimeSigner {
    const account = this.findAccountOrThrow(accountId);
    return this.signerForStoredAccount(account);
  }

  async signMessage(input: { accountId?: string; message: SignableMessage }): Promise<Hex> {
    const signer = this.resolveSigner(input.accountId);
    return signer.signMessage({ message: input.message });
  }

  async signTypedData<
    typedData extends TypedData | Record<string, unknown>,
    primaryType extends keyof typedData | 'EIP712Domain',
  >(input: { accountId?: string } & TypedDataDefinition<typedData, primaryType>): Promise<Hex> {
    const { accountId, ...typedDataInput } = input;
    const signer = this.resolveSigner(accountId);
    return signer.signTypedData(typedDataInput as TypedDataDefinition<typedData, primaryType>);
  }

  async signTransaction<transaction extends TransactionSerializable = TransactionSerializable>(
    input: { accountId?: string; transaction: transaction }
  ): Promise<Hex> {
    const signer = this.resolveSigner(input.accountId);
    return signer.signTransaction(input.transaction);
  }

  private resolveSigner(accountId?: string): RuntimeSigner {
    const account = this.resolveSigningAccount(accountId);
    return this.signerForStoredAccount(account);
  }

  private resolveSigningAccount(accountId?: string): StoredAccount {
    const { file } = this.requireUnlocked();
    const targetId = accountId ?? file.selectedAccountId;
    if (!targetId) throw new WalletError('NO_SELECTED_ACCOUNT', 'No selected account');
    return this.findAccountOrThrow(targetId);
  }

  private signerForStoredAccount(account: StoredAccount): RuntimeSigner {
    const signer = this.signers.get(addressKey(account.address));
    if (!signer && account.type === 'watch') throw new WalletError('NO_PRIVATE_KEY', 'Watch accounts cannot sign');
    if (!signer && account.type === 'hardware') throw new WalletError('NO_PRIVATE_KEY', 'Hardware accounts require an external signer');
    if (!signer && account.type === 'agent') throw new WalletError('NO_PRIVATE_KEY', 'Agent accounts require an external signer');
    if (!signer) throw new WalletError('LOCKED', 'Signer is not available');
    return signer;
  }

  private async readVaultCandidates(): Promise<VaultCandidate[]> {
    const [raw, backupRaw] = await Promise.all([
      this.storage.read(),
      this.storage.readBackup?.() ?? Promise.resolve(null)
    ]);
    if (!raw && !backupRaw) throw new WalletError('VAULT_NOT_INITIALIZED', 'Vault is not initialized');

    const candidates: VaultCandidate[] = [];
    let parseError: unknown = null;

    if (raw) {
      try {
        const migrated = migrateVaultFile(JSON.parse(raw));
        candidates.push({ source: 'current', file: migrated.file, migrated: migrated.migrated });
      } catch (error) {
        parseError ??= error;
      }
    }

    if (backupRaw && backupRaw !== raw) {
      try {
        const migrated = migrateVaultFile(JSON.parse(backupRaw));
        candidates.push({ source: 'backup', file: migrated.file, migrated: migrated.migrated });
      } catch (error) {
        parseError ??= error;
      }
    }

    if (!candidates.length) {
      throw new WalletError('UNSUPPORTED_VAULT', 'Vault schema is not supported', { cause: parseError });
    }
    return candidates;
  }

  private async loadCandidate(password: string, candidate: VaultCandidate): Promise<LoadedVaultState> {
    const { file } = candidate;
    const dkey = await this.crypto.deriveKey(password, hexToBytes(file.salt), file.kdf);
    await this.verifyDkey(dkey, file);

    let mnemonic: string;
    let mnemonicPassphrase = '';
    try {
      mnemonic = normalizeMnemonic(await this.crypto.decrypt(dkey, file.mnemonic));
      if (file.mnemonicPassphrase) {
        mnemonicPassphrase = await this.crypto.decrypt(dkey, file.mnemonicPassphrase);
      }
    } catch (error) {
      throw new WalletError('VAULT_CORRUPTED', 'Mnemonic material cannot be decrypted', { cause: error });
    }

    const pkey = await this.crypto.deriveKey(password, hexToBytes(file.profileSalt), file.kdf);
    const signers = new Map<string, RuntimeSigner>();
    try {
      for (const account of file.accounts) {
        if (account.type === 'watch' || account.type === 'hardware' || account.type === 'agent') continue;
        signers.set(addressKey(account.address), await this.buildSigner(account, dkey, mnemonic, mnemonicPassphrase));
      }
    } catch (error) {
      if (error instanceof WalletError && error.code === 'BAD_PASSWORD') {
        throw new WalletError('VAULT_CORRUPTED', 'Stored account key cannot be decrypted', { cause: error });
      }
      throw error;
    }

    return { source: candidate.source, file, dkey, pkey, mnemonic, mnemonicPassphrase, signers };
  }

  private requireUnlocked(): { file: VaultFileV2; dkey: Uint8Array; pkey: Uint8Array } {
    if (!this.file || !this.dkey || !this.pkey) throw new WalletError('LOCKED', 'Wallet is locked');
    return { file: this.file, dkey: this.dkey, pkey: this.pkey };
  }

  private async verifyDkey(dkey: Uint8Array, file: VaultFileV2): Promise<void> {
    try {
      const verifier = await this.crypto.decrypt(dkey, file.verifier);
      if (verifier !== VERIFIER_PLAINTEXT) throw new Error('verifier mismatch');
    } catch (error) {
      throw new WalletError('BAD_PASSWORD', 'Password is incorrect', { cause: error });
    }
  }

  private async deriveAndVerifyFreshDkey(password: string): Promise<Uint8Array> {
    assertPasswordPolicy(password);
    const { file } = this.requireUnlocked();
    const dkey = await this.crypto.deriveKey(password, hexToBytes(file.salt), file.kdf);
    await this.verifyDkey(dkey, file);
    return dkey;
  }

  private async buildSigner(account: StoredAccount, dkey: Uint8Array, mnemonic: string, passphrase: string): Promise<RuntimeSigner> {
    if (account.type === 'hd') {
      const privateKey = deriveEvmAccount(mnemonic, account.hdIndex, passphrase).privateKey;
      return privateKeyToAccount(privateKey);
    }
    if (account.type === 'watch') {
      throw new WalletError('NO_PRIVATE_KEY', 'Watch accounts cannot sign');
    }
    if (account.type === 'hardware') {
      throw new WalletError('NO_PRIVATE_KEY', 'Hardware accounts require an external signer');
    }
    if (account.type === 'agent') {
      throw new WalletError('NO_PRIVATE_KEY', 'Agent accounts require an external signer');
    }
    const privateKey = normalizePrivateKey(await this.crypto.decrypt(dkey, account.key));
    return privateKeyToAccount(privateKey);
  }

  private async readActivityRecords(): Promise<WalletActivityRecord[]> {
    const { file, pkey } = this.requireUnlocked();
    if (!file.activity) return [];
    try {
      const parsed = JSON.parse(await this.crypto.decrypt(pkey, file.activity));
      return Array.isArray(parsed) ? parsed as WalletActivityRecord[] : [];
    } catch (error) {
      throw new WalletError('VAULT_CORRUPTED', 'Activity index cannot be decrypted', { cause: error });
    }
  }

  private async writeActivityRecords(records: WalletActivityRecord[]): Promise<void> {
    const { file, pkey } = this.requireUnlocked();
    file.activity = await this.crypto.encrypt(pkey, JSON.stringify(records));
    await this.persist();
  }

  private async finishAdd(account: StoredAccount, signer?: RuntimeSigner): Promise<PublicAccount> {
    const { file } = this.requireUnlocked();
    file.accounts.push(account);
    if (signer) this.signers.set(addressKey(account.address), signer);
    file.selectedAccountId = account.id;
    await this.persist();
    return publicAccount(account);
  }

  private findAccountOrThrow(accountId: string): StoredAccount {
    const { file } = this.requireUnlocked();
    const account = file.accounts.find((candidate) => candidate.id === accountId);
    if (!account) throw new WalletError('NO_SUCH_ACCOUNT', 'Account not found');
    return account;
  }

  private assertNoDuplicateAddress(address: `0x${string}`): void {
    const { file } = this.requireUnlocked();
    const key = address.toLowerCase();
    if (file.accounts.some((account) => account.address.toLowerCase() === key)) {
      throw new WalletError('ACCOUNT_EXISTS', 'Account already exists');
    }
  }

  private repairLoadedFile(): boolean {
    const { file } = this.requireUnlocked();
    let changed = false;
    const seen = new Set<string>();
    for (const account of file.accounts) {
      const key = account.address.toLowerCase();
      if (seen.has(key)) throw new WalletError('VAULT_CORRUPTED', 'Vault contains duplicate accounts');
      seen.add(key);
    }

    const maxHdIndex = file.accounts.reduce((max, account) => account.type === 'hd' ? Math.max(max, account.hdIndex) : max, -1);
    if (file.derivation.nextAddressIndex <= maxHdIndex) {
      file.derivation.nextAddressIndex = maxHdIndex + 1;
      changed = true;
    }

    if (file.selectedAccountId && !file.accounts.some((account) => account.id === file.selectedAccountId)) {
      file.selectedAccountId = file.accounts.find((account) => !account.hidden)?.id ?? file.accounts[0]?.id ?? null;
      changed = true;
    }

    return changed;
  }

  private async persist(): Promise<void> {
    const { file } = this.requireUnlocked();
    await this.storage.writeAtomic(JSON.stringify(file, null, 2));
  }

  private async persistRecovered(): Promise<void> {
    const { file } = this.requireUnlocked();
    const data = JSON.stringify(file, null, 2);
    if (this.storage.writeRecovered) {
      await this.storage.writeRecovered(data);
    } else {
      await this.storage.writeAtomic(data);
    }
  }
}
