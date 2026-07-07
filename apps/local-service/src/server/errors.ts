import { isWalletError, normalizeWalletError, WalletError, type WalletErrorCode } from '@hd-wallet/shared';

export type ApiErrorBody = {
  ok: false;
  error: {
    code: WalletErrorCode;
    message: string;
    retryAfterMs?: number;
  };
};

const statusByCode: Partial<Record<WalletErrorCode, number>> = {
  BAD_REQUEST: 400,
  BAD_ADDRESS: 400,
  BAD_PASSWORD: 400,
  INVALID_MNEMONIC: 400,
  INVALID_PRIVATE_KEY: 400,
  INVALID_PASSWORD: 401,
  LOCKED: 423,
  LOCKED_OUT: 429,
  VAULT_EXISTS: 409,
  VAULT_NOT_INITIALIZED: 404,
  ACCOUNT_EXISTS: 409,
  NO_SUCH_ACCOUNT: 404,
  NO_SELECTED_ACCOUNT: 409,
  NO_HD_SEED: 409,
  ALREADY_BACKED_UP: 409,
  CANNOT_REMOVE_HD: 409,
  NO_PRIVATE_KEY: 409,
  CHAIN_CLIENT_NOT_CONFIGURED: 501,
  TOKEN_CLIENT_NOT_CONFIGURED: 501,
  HARDWARE_SIGNER_NOT_CONFIGURED: 501,
  AGENT_SIGNER_NOT_CONFIGURED: 501,
  SECURE_UNLOCK_NOT_CONFIGURED: 501,
  SECURE_UNLOCK_UNAVAILABLE: 409,
  UNSUPPORTED_METHOD: 405,
  CHAIN_SWITCH_UNSUPPORTED: 409,
  USER_REJECTED: 400,
  APPROVAL_TIMEOUT: 408,
  EMPTY_NAME: 400,
  VAULT_CORRUPTED: 500,
  UNSUPPORTED_VAULT: 500
};

export function httpStatusForWalletErrorCode(code: WalletErrorCode): number {
  return statusByCode[code] ?? 500;
}

export function toWalletHttpError(error: unknown): { status: number; body: ApiErrorBody } {
  const walletError = isWalletError(error)
    ? error
    : error instanceof SyntaxError
      ? new WalletError('BAD_REQUEST', 'Invalid JSON body', { cause: error })
      : normalizeWalletError(error);

  const retryAfterMs = walletError.retryAfterMs;
  return {
    status: httpStatusForWalletErrorCode(walletError.code),
    body: {
      ok: false,
      error: {
        code: walletError.code,
        message: walletError.message || walletError.code,
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {})
      }
    }
  };
}
