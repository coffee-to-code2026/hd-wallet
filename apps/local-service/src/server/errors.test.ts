import { describe, expect, it } from 'vitest';
import { WalletError } from '@hd-wallet/shared';
import { httpStatusForWalletErrorCode, toWalletHttpError } from './errors';

describe('local-service error mapping', () => {
  it('maps stable wallet error codes to HTTP statuses', () => {
    expect(httpStatusForWalletErrorCode('BAD_REQUEST')).toBe(400);
    expect(httpStatusForWalletErrorCode('INVALID_PASSWORD')).toBe(401);
    expect(httpStatusForWalletErrorCode('LOCKED')).toBe(423);
    expect(httpStatusForWalletErrorCode('LOCKED_OUT')).toBe(429);
  });

  it('keeps wallet error code and retry metadata in the JSON envelope', () => {
    const mapped = toWalletHttpError(new WalletError('LOCKED_OUT', 'Too many attempts', { retryAfterMs: 5000 }));
    expect(mapped.status).toBe(429);
    expect(mapped.body).toEqual({
      ok: false,
      error: {
        code: 'LOCKED_OUT',
        message: 'Too many attempts',
        retryAfterMs: 5000
      }
    });
  });
});
