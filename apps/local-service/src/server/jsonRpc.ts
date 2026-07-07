import { isWalletError, WalletError } from '@hd-wallet/shared';

export type JsonRpcId = string | number | null;

export type JsonRpcRequest = {
  jsonrpc?: '2.0';
  id?: JsonRpcId;
  method: string;
  params?: unknown[] | Record<string, unknown>;
};

export type JsonRpcSuccess = {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result: unknown;
};

export type JsonRpcErrorObject = {
  code: number;
  message: string;
  data?: unknown;
};

export type JsonRpcErrorResponse = {
  jsonrpc: '2.0';
  id: JsonRpcId;
  error: JsonRpcErrorObject;
};

export type JsonRpcResponse = JsonRpcSuccess | JsonRpcErrorResponse;

export function isJsonRpcRequest(value: unknown): value is JsonRpcRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  if (input.jsonrpc !== undefined && input.jsonrpc !== '2.0') return false;
  if (typeof input.method !== 'string' || !input.method.trim()) return false;
  if (input.id !== undefined && typeof input.id !== 'string' && typeof input.id !== 'number' && input.id !== null) return false;
  if (input.params !== undefined && (typeof input.params !== 'object' || input.params === null)) return false;
  return true;
}

export function jsonRpcId(value: unknown): JsonRpcId {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const id = (value as Record<string, unknown>).id;
  return typeof id === 'string' || typeof id === 'number' || id === null ? id : null;
}

function codeForError(error: unknown): number {
  if (error instanceof SyntaxError) return -32700;
  if (!isWalletError(error)) return -32000;
  if (error.code === 'UNSUPPORTED_METHOD') return -32601;
  if (error.code === 'BAD_REQUEST' || error.code === 'BAD_ADDRESS') return -32602;
  if (error.code === 'USER_REJECTED') return 4001;
  if (error.code === 'CHAIN_SWITCH_UNSUPPORTED') return 4902;
  return -32000;
}

export function toJsonRpcErrorResponse(error: unknown, id: JsonRpcId = null): JsonRpcErrorResponse {
  const walletError = isWalletError(error)
    ? error
    : error instanceof SyntaxError
      ? new WalletError('BAD_REQUEST', 'Parse error', { cause: error })
      : null;
  return {
    jsonrpc: '2.0',
    id,
    error: {
      code: codeForError(error),
      message: walletError?.message || (error instanceof Error ? error.message : 'JSON-RPC request failed'),
      ...(walletError ? { data: { code: walletError.code, retryAfterMs: walletError.retryAfterMs } } : {})
    }
  };
}
