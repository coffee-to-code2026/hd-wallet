import { describe, expect, it } from 'vitest';
import { WalletError } from '@hd-wallet/shared';
import { assertValidMnemonic, deriveEvmAccount, evmPathForIndex, generateMnemonic, mnemonicWordCount, normalizeMnemonic, validateMnemonic } from './hd';

const MNEMONIC = 'test test test test test test test test test test test junk';

describe('hd helpers', () => {
  it('generates valid mnemonics for every supported BIP39 word count', () => {
    for (const wordCount of [12, 15, 18, 21, 24] as const) {
      const mnemonic = generateMnemonic(wordCount);
      expect(validateMnemonic(mnemonic)).toBe(true);
      expect(mnemonicWordCount(mnemonic)).toBe(wordCount);
    }
  });

  it('derives stable EVM accounts by BIP44 index and passphrase', () => {
    const first = deriveEvmAccount(MNEMONIC, 0);
    const firstAgain = deriveEvmAccount(MNEMONIC, 0);
    const firstWithPassphrase = deriveEvmAccount(MNEMONIC, 0, 'secret phrase');
    const second = deriveEvmAccount(MNEMONIC, 1);
    expect(first.path).toBe("m/44'/60'/0'/0/0");
    expect(evmPathForIndex(2)).toBe("m/44'/60'/0'/0/2");
    expect(first.address).toBe(firstAgain.address);
    expect(first.privateKey).toBe(firstAgain.privateKey);
    expect(firstWithPassphrase.address).not.toBe(first.address);
    expect(second.address).not.toBe(first.address);
  });

  it('rejects invalid mnemonics and unsupported word counts', () => {
    expect(() => assertValidMnemonic('not a valid phrase')).toThrow(WalletError);
    expect(validateMnemonic('test test test')).toBe(false);
  });

  it('normalizes mnemonic spacing and casing before validation', () => {
    const noisy = `  ${MNEMONIC.toUpperCase().replaceAll(' ', '   ')}  `;
    expect(normalizeMnemonic(noisy)).toBe(MNEMONIC);
    expect(assertValidMnemonic(noisy)).toBe(MNEMONIC);
  });
});
