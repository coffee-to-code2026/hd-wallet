import { describe, expect, it } from 'vitest';
import { migrateVaultFile, vaultFileV2Schema } from './schema';

const LEGACY_V2_VAULT = {
  version: 2,
  salt: '00'.repeat(16),
  verifier: { iv: '00'.repeat(12), ct: '', tag: '00'.repeat(16) },
  mnemonic: { iv: '00'.repeat(12), ct: '', tag: '00'.repeat(16) },
  nextHdIndex: 3,
  hdBackedUp: false,
  accounts: [],
  selected: null,
  scryptN: 131072,
  profileSalt: '11'.repeat(16)
};

describe('vault schema', () => {
  it('rejects legacy-shaped vaults without structured metadata', () => {
    expect(() => vaultFileV2Schema.parse(LEGACY_V2_VAULT)).toThrow();
  });

  it('migrates legacy-shaped v2 vaults into the current strict schema', () => {
    const migrated = migrateVaultFile(LEGACY_V2_VAULT);
    expect(migrated).toMatchObject({
      migrated: true,
      fromVersion: 2,
      toVersion: 2,
      file: {
        version: 2,
        kdf: { name: 'scrypt', N: 131072, r: 8, p: 1, dkLen: 32 },
        mnemonicMeta: { wordCount: 12, backedUp: false, createdAt: 0 },
        derivation: { nextAddressIndex: 3 },
        selectedAccountId: null
      }
    });
    expect(vaultFileV2Schema.parse(migrated.file)).toEqual(migrated.file);
  });
});
