import { describe, expect, it } from 'vitest';
import { WalletError } from '@hd-wallet/shared';
import { createWebCryptoWalletCryptoAdapter } from './webcrypto';
import { hexToBytes } from './bytes';
import type { KdfParams } from '@hd-wallet/shared';

const TEST_KDF: KdfParams = { name: 'scrypt', N: 1024, r: 8, p: 1, dkLen: 32 };

describe('web crypto adapter', () => {
  it('derives stable keys for the same password and salt', async () => {
    const crypto = createWebCryptoWalletCryptoAdapter();
    const salt = hexToBytes('000102030405060708090a0b0c0d0e0f');
    const a = await crypto.deriveKey('correct horse battery staple', salt, TEST_KDF);
    const b = await crypto.deriveKey('correct horse battery staple', salt, TEST_KDF);
    const c = await crypto.deriveKey('correct horse battery staple', hexToBytes('101112131415161718191a1b1c1d1e1f'), TEST_KDF);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(Array.from(a)).not.toEqual(Array.from(c));
  });

  it('encrypts, decrypts, and rejects wrong keys or tampered tags', async () => {
    const crypto = createWebCryptoWalletCryptoAdapter();
    const salt = hexToBytes('000102030405060708090a0b0c0d0e0f');
    const key = await crypto.deriveKey('password-123', salt, TEST_KDF);
    const wrong = await crypto.deriveKey('wrong-password', salt, TEST_KDF);
    const a = await crypto.encrypt(key, 'secret payload');
    const b = await crypto.encrypt(key, 'secret payload');

    expect(a.iv).not.toBe(b.iv);
    expect(await crypto.decrypt(key, a)).toBe('secret payload');
    await expect(crypto.decrypt(wrong, a)).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(crypto.decrypt(key, { ...a, ct: a.ct.replace(/.$/, a.ct.endsWith('0') ? '1' : '0') })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
    await expect(crypto.decrypt(key, { ...a, tag: a.tag.replace(/.$/, a.tag.endsWith('0') ? '1' : '0') })).rejects.toMatchObject({ code: 'BAD_PASSWORD' });
  });
});
