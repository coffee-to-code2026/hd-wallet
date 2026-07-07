import { generateMnemonic as generateBip39Mnemonic, mnemonicToSeedSync, validateMnemonic as validateBip39Mnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english';
import { HDKey } from '@scure/bip32';
import { privateKeyToAccount } from 'viem/accounts';
import { WalletError, type WordCount } from '@hd-wallet/shared';
import { to0xHex } from './crypto/bytes';

export type DerivedEvmAccount = {
  address: `0x${string}`;
  privateKey: `0x${string}`;
  path: string;
  hdIndex: number;
};

const STRENGTH_BY_WORD_COUNT: Record<WordCount, number> = {
  12: 128,
  15: 160,
  18: 192,
  21: 224,
  24: 256
};

export function normalizeMnemonic(mnemonic: string): string {
  return mnemonic.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function mnemonicWordCount(mnemonic: string): WordCount {
  const count = normalizeMnemonic(mnemonic).split(' ').filter(Boolean).length;
  if (count === 12 || count === 15 || count === 18 || count === 21 || count === 24) return count;
  throw new WalletError('INVALID_MNEMONIC', 'Mnemonic must be 12, 15, 18, 21, or 24 words');
}

export function validateMnemonic(mnemonic: string): boolean {
  const phrase = normalizeMnemonic(mnemonic);
  try {
    mnemonicWordCount(phrase);
    return validateBip39Mnemonic(phrase, wordlist);
  } catch {
    return false;
  }
}

export function assertValidMnemonic(mnemonic: string): string {
  const phrase = normalizeMnemonic(mnemonic);
  if (!validateMnemonic(phrase)) {
    throw new WalletError('INVALID_MNEMONIC', 'Invalid mnemonic');
  }
  return phrase;
}

export function generateMnemonic(wordCount: WordCount = 12): string {
  return generateBip39Mnemonic(wordlist, STRENGTH_BY_WORD_COUNT[wordCount]);
}

export function evmPathForIndex(index: number): string {
  if (!Number.isInteger(index) || index < 0) {
    throw new WalletError('BAD_ADDRESS', 'Invalid HD index');
  }
  return `m/44'/60'/0'/0/${index}`;
}

export function privateKeyToEvmAddress(privateKey: `0x${string}`): `0x${string}` {
  return privateKeyToAccount(privateKey).address;
}

export function deriveEvmAccount(mnemonic: string, index: number, passphrase = ''): DerivedEvmAccount {
  const phrase = assertValidMnemonic(mnemonic);
  const path = evmPathForIndex(index);
  const seed = mnemonicToSeedSync(phrase, passphrase);
  const child = HDKey.fromMasterSeed(seed).derive(path);
  if (!child.privateKey) {
    throw new WalletError('NO_PRIVATE_KEY', 'Derived child has no private key');
  }
  const privateKey = to0xHex(child.privateKey);
  const account = privateKeyToAccount(privateKey);
  return {
    address: account.address,
    privateKey,
    path,
    hdIndex: index
  };
}
