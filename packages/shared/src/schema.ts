import { z } from 'zod';
import { WalletError } from './errors';
import type { VaultFileV2 } from './types';

export const wordCountSchema = z.union([z.literal(12), z.literal(15), z.literal(18), z.literal(21), z.literal(24)]);

export const kdfParamsSchema = z.object({
  name: z.literal('scrypt'),
  N: z.number().int().min(1024),
  r: z.number().int().min(1),
  p: z.number().int().min(1),
  dkLen: z.literal(32)
});

export const encBlobSchema = z.object({
  alg: z.literal('aes-256-gcm'),
  iv: z.string().regex(/^[0-9a-fA-F]{24}$/),
  ct: z.string().regex(/^[0-9a-fA-F]*$/),
  tag: z.string().regex(/^[0-9a-fA-F]{32}$/)
});

const baseAccountSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(40),
  address: z.custom<`0x${string}`>((value) => typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value)),
  hidden: z.boolean().optional(),
  createdAt: z.number().int().nonnegative()
});

export const hdAccountSchema = baseAccountSchema.extend({
  type: z.literal('hd'),
  hdIndex: z.number().int().nonnegative(),
  path: z.string().min(1)
});

export const importedAccountSchema = baseAccountSchema.extend({
  type: z.literal('imported'),
  key: encBlobSchema
});

export const watchAccountSchema = baseAccountSchema.extend({
  type: z.literal('watch')
});

export const hardwareAccountSchema = baseAccountSchema.extend({
  type: z.literal('hardware'),
  device: z.string().min(1).max(80),
  path: z.string().min(1).max(120).optional(),
  xpub: z.string().min(1).max(240).optional()
});

export const agentAccountSchema = baseAccountSchema.extend({
  type: z.literal('agent'),
  agentId: z.string().min(1).max(120),
  policyId: z.string().min(1).max(120).optional()
});

export const storedAccountSchema = z.discriminatedUnion('type', [
  hdAccountSchema,
  importedAccountSchema,
  watchAccountSchema,
  hardwareAccountSchema,
  agentAccountSchema
]);

export const vaultFileV2Schema = z.object({
  version: z.literal(2),
  kdf: kdfParamsSchema,
  salt: z.string().regex(/^[0-9a-fA-F]{32}$/),
  profileSalt: z.string().regex(/^[0-9a-fA-F]{32}$/),
  verifier: encBlobSchema,
  mnemonic: encBlobSchema,
  mnemonicPassphrase: encBlobSchema.optional(),
  activity: encBlobSchema.optional(),
  mnemonicMeta: z.object({
    wordCount: wordCountSchema,
    hasPassphrase: z.boolean().optional(),
    backedUp: z.boolean(),
    createdAt: z.number().int().nonnegative()
  }),
  derivation: z.object({
    standard: z.literal('bip44'),
    coinType: z.literal(60),
    accountIndex: z.literal(0),
    changeIndex: z.literal(0),
    nextAddressIndex: z.number().int().nonnegative()
  }),
  accounts: z.array(storedAccountSchema),
  selectedAccountId: z.string().nullable()
}).strict();

export function parseVaultFileV2(input: unknown): VaultFileV2 {
  return vaultFileV2Schema.parse(input) as VaultFileV2;
}

export type VaultMigrationResult = {
  file: VaultFileV2;
  migrated: boolean;
  fromVersion: number;
  toVersion: 2;
};

function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === 'object' && input !== null && !Array.isArray(input);
}

function withAesGcmAlg(input: unknown): unknown {
  if (!isRecord(input)) return input;
  if (input.alg !== undefined) return input;
  return { alg: 'aes-256-gcm', ...input };
}

function normalizeLegacyAccount(input: unknown): unknown {
  if (!isRecord(input)) return input;
  const account = { ...input };
  if (typeof account.createdAt !== 'number') account.createdAt = 0;
  if (account.type === 'hd' && typeof account.path !== 'string' && Number.isInteger(account.hdIndex)) {
    account.path = `m/44'/60'/0'/0/${account.hdIndex}`;
  }
  if (account.type === 'imported') {
    account.key = withAesGcmAlg(account.key);
  }
  return account;
}

function migrateLegacyV2(input: Record<string, unknown>): VaultFileV2 {
  const kdf = isRecord(input.kdf)
    ? input.kdf
    : {
        name: 'scrypt',
        N: input.scryptN ?? 131072,
        r: input.scryptR ?? 8,
        p: input.scryptP ?? 1,
        dkLen: 32
      };

  const nextAddressIndex = input.nextHdIndex ?? (
    isRecord(input.derivation) ? input.derivation.nextAddressIndex : undefined
  ) ?? 0;
  const selectedAccountId = input.selectedAccountId ?? input.selected ?? null;

  return parseVaultFileV2({
    version: 2,
    kdf,
    salt: input.salt,
    profileSalt: input.profileSalt ?? input.salt,
    verifier: withAesGcmAlg(input.verifier),
    mnemonic: withAesGcmAlg(input.mnemonic),
    ...(input.mnemonicPassphrase ? { mnemonicPassphrase: withAesGcmAlg(input.mnemonicPassphrase) } : {}),
    ...(input.activity ? { activity: withAesGcmAlg(input.activity) } : {}),
    mnemonicMeta: isRecord(input.mnemonicMeta)
      ? input.mnemonicMeta
      : {
          wordCount: input.wordCount ?? 12,
          backedUp: input.hdBackedUp ?? false,
          createdAt: input.createdAt ?? 0
        },
    derivation: isRecord(input.derivation)
      ? input.derivation
      : {
          standard: 'bip44',
          coinType: 60,
          accountIndex: 0,
          changeIndex: 0,
          nextAddressIndex
        },
    accounts: Array.isArray(input.accounts) ? input.accounts.map(normalizeLegacyAccount) : [],
    selectedAccountId
  });
}

export function migrateVaultFile(input: unknown): VaultMigrationResult {
  if (!isRecord(input)) {
    throw new WalletError('UNSUPPORTED_VAULT', 'Vault file must be an object');
  }
  const fromVersion = typeof input.version === 'number' ? input.version : 0;
  if (fromVersion !== 2) {
    throw new WalletError('UNSUPPORTED_VAULT', `Unsupported vault version: ${String(input.version)}`);
  }

  try {
    return {
      file: parseVaultFileV2(input),
      migrated: false,
      fromVersion,
      toVersion: 2
    };
  } catch (strictError) {
    try {
      return {
        file: migrateLegacyV2(input),
        migrated: true,
        fromVersion,
        toVersion: 2
      };
    } catch (migrationError) {
      throw new WalletError('UNSUPPORTED_VAULT', 'Vault schema is not supported', { cause: migrationError ?? strictError });
    }
  }
}
