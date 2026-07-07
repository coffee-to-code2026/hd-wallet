export type WalletErrorCode =
  | 'VAULT_EXISTS'
  | 'VAULT_NOT_INITIALIZED'
  | 'UNSUPPORTED_VAULT'
  | 'BAD_PASSWORD'
  | 'LOCKED_OUT'
  | 'LOCKED'
  | 'INVALID_PASSWORD'
  | 'INVALID_MNEMONIC'
  | 'INVALID_PRIVATE_KEY'
  | 'ACCOUNT_EXISTS'
  | 'NO_SUCH_ACCOUNT'
  | 'NO_SELECTED_ACCOUNT'
  | 'NO_HD_SEED'
  | 'ALREADY_BACKED_UP'
  | 'CANNOT_REMOVE_HD'
  | 'NO_PRIVATE_KEY'
  | 'BAD_ADDRESS'
  | 'CHAIN_CLIENT_NOT_CONFIGURED'
  | 'TOKEN_CLIENT_NOT_CONFIGURED'
  | 'HARDWARE_SIGNER_NOT_CONFIGURED'
  | 'AGENT_SIGNER_NOT_CONFIGURED'
  | 'SECURE_UNLOCK_NOT_CONFIGURED'
  | 'SECURE_UNLOCK_UNAVAILABLE'
  | 'UNSUPPORTED_METHOD'
  | 'BAD_REQUEST'
  | 'CHAIN_SWITCH_UNSUPPORTED'
  | 'USER_REJECTED'
  | 'APPROVAL_TIMEOUT'
  | 'POLICY_VIOLATION'
  | 'EMPTY_NAME'
  | 'VAULT_CORRUPTED';

export class WalletError extends Error {
  readonly code: WalletErrorCode;
  readonly retryAfterMs?: number;

  constructor(code: WalletErrorCode, message?: string, options?: { retryAfterMs?: number; cause?: unknown }) {
    super(message ?? code, { cause: options?.cause });
    this.name = 'WalletError';
    this.code = code;
    this.retryAfterMs = options?.retryAfterMs;
  }
}

export function walletError(code: WalletErrorCode, message?: string, options?: { retryAfterMs?: number; cause?: unknown }): WalletError {
  return new WalletError(code, message, options);
}

export function isWalletError(error: unknown): error is WalletError {
  return error instanceof WalletError;
}

export function normalizeWalletError(error: unknown, fallback: WalletErrorCode = 'VAULT_CORRUPTED'): WalletError {
  if (isWalletError(error)) return error;
  return new WalletError(fallback, fallback, { cause: error });
}
