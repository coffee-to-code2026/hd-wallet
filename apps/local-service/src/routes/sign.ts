import { WalletError } from '@hd-wallet/shared';
import type { Hex, SignableMessage, TransactionSerializable } from 'viem';
import type { RouteDefinition } from '../server/http';
import { requireObjectBody } from '../server/http';

const BIGINT_FIELDS = new Set(['value', 'gas', 'gasPrice', 'maxFeePerGas', 'maxPriorityFeePerGas']);

function optionalAccountId(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

function parseQuantity(value: unknown, field: string): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  if (typeof value === 'string' && /^0x[0-9a-fA-F]+$/.test(value)) return BigInt(value);
  throw new WalletError('BAD_REQUEST', `${field} must be a decimal or hex quantity`);
}

function normalizeTransaction(input: unknown): TransactionSerializable {
  const transaction = requireObjectBody<Record<string, unknown>>(input);
  const normalized: Record<string, unknown> = { ...transaction };
  for (const key of BIGINT_FIELDS) {
    if (normalized[key] !== undefined) normalized[key] = parseQuantity(normalized[key], key);
  }
  if (normalized.data !== undefined && typeof normalized.data !== 'string') throw new WalletError('BAD_REQUEST', 'transaction.data must be hex');
  if (normalized.to !== undefined && typeof normalized.to !== 'string') throw new WalletError('BAD_REQUEST', 'transaction.to must be an address');
  return normalized as TransactionSerializable;
}

export function createSignRoutes(): RouteDefinition[] {
  return [
    {
      method: 'POST',
      path: '/sign/message',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ accountId?: unknown; message?: unknown }>(body);
        if (input.message === undefined) throw new WalletError('BAD_REQUEST', 'message is required');
        return runtime.service.sign.signMessage({
          accountId: optionalAccountId(input.accountId),
          message: input.message as SignableMessage
        });
      }
    },
    {
      method: 'POST',
      path: '/sign/typed-data',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<Record<string, unknown>>(body);
        return runtime.service.sign.signTypedData(input as never);
      }
    },
    {
      method: 'POST',
      path: '/sign/transaction',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ accountId?: unknown; transaction?: unknown }>(body);
        if (!input.transaction) throw new WalletError('BAD_REQUEST', 'transaction is required');
        return runtime.service.sign.signTransaction({
          accountId: optionalAccountId(input.accountId),
          transaction: normalizeTransaction(input.transaction)
        });
      }
    },
    {
      method: 'POST',
      path: '/provider/request',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ method?: unknown; params?: unknown }>(body);
        if (typeof input.method !== 'string') throw new WalletError('BAD_REQUEST', 'method is required');
        return runtime.service.provider.request({ method: input.method, params: input.params as unknown[] | Record<string, unknown> | undefined });
      }
    }
  ];
}

export function asHex(value: unknown, field: string): Hex {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]*$/.test(value)) throw new WalletError('BAD_REQUEST', `${field} must be hex`);
  return value as Hex;
}
