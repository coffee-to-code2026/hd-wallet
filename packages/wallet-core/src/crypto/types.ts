import type { EncBlob, KdfParams } from '@hd-wallet/shared';

export type WalletCryptoAdapter = {
  randomBytes(length: number): Uint8Array;
  deriveKey(password: string, salt: Uint8Array, params: KdfParams): Promise<Uint8Array>;
  encrypt(key: Uint8Array, plaintext: string): Promise<EncBlob>;
  decrypt(key: Uint8Array, blob: EncBlob): Promise<string>;
};

export const DEFAULT_KDF: KdfParams = {
  name: 'scrypt',
  N: 131_072,
  r: 8,
  p: 1,
  dkLen: 32
};
