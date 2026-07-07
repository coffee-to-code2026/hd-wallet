import { scryptAsync } from '@noble/hashes/scrypt';
import { WalletError, type EncBlob, type KdfParams } from '@hd-wallet/shared';
import { bytesToHex, bytesToUtf8, hexToBytes, utf8ToBytes } from './bytes';
import type { WalletCryptoAdapter } from './types';

function getCrypto(): Crypto {
  if (!globalThis.crypto?.subtle) {
    throw new WalletError('VAULT_CORRUPTED', 'WebCrypto is not available in this runtime');
  }
  return globalThis.crypto;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function importAesKey(key: Uint8Array): Promise<CryptoKey> {
  return getCrypto().subtle.importKey('raw', toArrayBuffer(key), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export function createWebCryptoWalletCryptoAdapter(): WalletCryptoAdapter {
  return {
    randomBytes(length: number): Uint8Array {
      const bytes = new Uint8Array(length);
      getCrypto().getRandomValues(bytes);
      return bytes;
    },

    async deriveKey(password: string, salt: Uint8Array, params: KdfParams): Promise<Uint8Array> {
      if (params.name !== 'scrypt') {
        throw new WalletError('UNSUPPORTED_VAULT', 'Unsupported KDF');
      }
      return scryptAsync(utf8ToBytes(password), salt, {
        N: params.N,
        r: params.r,
        p: params.p,
        dkLen: params.dkLen
      });
    },

    async encrypt(key: Uint8Array, plaintext: string): Promise<EncBlob> {
      const iv = this.randomBytes(12);
      const cryptoKey = await importAesKey(key);
      const ctWithTag = new Uint8Array(await getCrypto().subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv), tagLength: 128 }, cryptoKey, toArrayBuffer(utf8ToBytes(plaintext))));
      const ct = ctWithTag.slice(0, -16);
      const tag = ctWithTag.slice(-16);
      return {
        alg: 'aes-256-gcm',
        iv: bytesToHex(iv),
        ct: bytesToHex(ct),
        tag: bytesToHex(tag)
      };
    },

    async decrypt(key: Uint8Array, blob: EncBlob): Promise<string> {
      if (blob.alg !== 'aes-256-gcm') {
        throw new WalletError('UNSUPPORTED_VAULT', 'Unsupported encryption algorithm');
      }
      try {
        const iv = hexToBytes(blob.iv);
        const ct = hexToBytes(blob.ct);
        const tag = hexToBytes(blob.tag);
        const payload = new Uint8Array(ct.length + tag.length);
        payload.set(ct, 0);
        payload.set(tag, ct.length);
        const cryptoKey = await importAesKey(key);
        const plain = new Uint8Array(await getCrypto().subtle.decrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv), tagLength: 128 }, cryptoKey, toArrayBuffer(payload)));
        return bytesToUtf8(plain);
      } catch (error) {
        if (error instanceof WalletError) throw error;
        throw new WalletError('BAD_PASSWORD', 'Unable to decrypt vault data', { cause: error });
      }
    }
  };
}
