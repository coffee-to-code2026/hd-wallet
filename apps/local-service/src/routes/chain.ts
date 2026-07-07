import { WalletError } from '@hd-wallet/shared';
import { removeLocalServiceChain, upsertLocalServiceChain } from '../config';
import type { Hex, TransactionSerializable } from 'viem';
import type { RouteDefinition } from '../server/http';
import { requireObjectBody } from '../server/http';

type HexAddress = `0x${string}`;

const BIGINT_FIELDS = new Set(['value', 'gas', 'gasPrice', 'maxFeePerGas', 'maxPriorityFeePerGas', 'amount']);

export function parseQuantity(value: unknown, field: string, fallback?: bigint): bigint {
  if (value === undefined || value === null || value === '') {
    if (fallback !== undefined) return fallback;
    throw new WalletError('BAD_REQUEST', `${field} is required`);
  }
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  if (typeof value === 'string' && /^0x[0-9a-fA-F]+$/.test(value)) return BigInt(value);
  throw new WalletError('BAD_REQUEST', `${field} must be a decimal or hex quantity`);
}

export function optionalNumber(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (!Number.isInteger(value) || Number(value) < 0) throw new WalletError('BAD_REQUEST', `${field} must be a non-negative integer`);
  return Number(value);
}

export function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new WalletError('BAD_REQUEST', `${field} is required`);
  return value;
}

export function requireHexAddress(value: unknown, field: string): HexAddress {
  return requireString(value, field) as HexAddress;
}

export function optionalHex(value: unknown, field: string): Hex | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]*$/.test(value)) throw new WalletError('BAD_REQUEST', `${field} must be hex`);
  return value as Hex;
}

export function normalizeTransactionQuantities<T extends Record<string, unknown>>(input: T): T {
  const normalized: Record<string, unknown> = { ...input };
  for (const field of BIGINT_FIELDS) {
    if (normalized[field] !== undefined) normalized[field] = parseQuantity(normalized[field], field);
  }
  return normalized as T;
}

function chainInfoFromBody(body: unknown) {
  const input = requireObjectBody<Record<string, unknown>>(body);
  if (!Number.isInteger(input.chainId)) throw new WalletError('BAD_REQUEST', 'chainId is required');
  const nativeCurrency = input.nativeCurrency && typeof input.nativeCurrency === 'object'
    ? input.nativeCurrency as Record<string, unknown>
    : undefined;
  return {
    chainId: Number(input.chainId),
    rpcUrl: requireString(input.rpcUrl, 'rpcUrl'),
    ...(optionalString(input.name) ? { name: optionalString(input.name) } : {}),
    ...(nativeCurrency
      && typeof nativeCurrency.name === 'string'
      && typeof nativeCurrency.symbol === 'string'
      && typeof nativeCurrency.decimals === 'number'
      ? { nativeCurrency: { name: nativeCurrency.name, symbol: nativeCurrency.symbol, decimals: nativeCurrency.decimals } }
      : {})
  };
}

export function createChainRoutes(): RouteDefinition[] {
  return [
    {
      method: 'GET',
      path: '/chains',
      handler: ({ runtime }) => runtime.service.chain.listChains()
    },
    {
      method: 'GET',
      path: '/chains/selected',
      handler: ({ runtime }) => runtime.service.chain.selectedChain()
    },
    {
      method: 'POST',
      path: '/chains',
      handler: async ({ runtime, config, body }) => {
        const chain = chainInfoFromBody(body);
        await runtime.validateChainRpc(chain);
        const info = await runtime.service.chain.addChain(runtime.createChainConfig(chain));
        await upsertLocalServiceChain(config, chain);
        return info;
      }
    },
    {
      method: 'DELETE',
      path: '/chains',
      handler: async ({ runtime, config, body }) => {
        const input = requireObjectBody<{ chainId?: unknown }>(body);
        if (!Number.isInteger(input.chainId)) throw new WalletError('BAD_REQUEST', 'chainId is required');
        const result = await runtime.service.chain.removeChain({ chainId: Number(input.chainId) });
        await removeLocalServiceChain(config, Number(input.chainId));
        return result;
      }
    },
    {
      method: 'POST',
      path: '/chains/select',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ chainId?: unknown }>(body);
        if (!Number.isInteger(input.chainId)) throw new WalletError('BAD_REQUEST', 'chainId is required');
        return runtime.service.chain.selectChain({ chainId: Number(input.chainId) });
      }
    },
    {
      method: 'POST',
      path: '/chains/balance',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ accountId?: unknown; chainId?: unknown }>(body);
        return runtime.service.chain.getBalance({
          accountId: optionalString(input.accountId),
          chainId: optionalNumber(input.chainId, 'chainId')
        });
      }
    },
    {
      method: 'POST',
      path: '/chains/transfer-native',
      handler: ({ runtime, body }) => {
        const input = normalizeTransactionQuantities(requireObjectBody<Record<string, unknown>>(body));
        return runtime.service.chain.transferNative({
          accountId: optionalString(input.accountId),
          to: requireHexAddress(input.to, 'to'),
          value: parseQuantity(input.value, 'value'),
          data: optionalHex(input.data, 'data'),
          chainId: optionalNumber(input.chainId, 'chainId'),
          nonce: optionalNumber(input.nonce, 'nonce'),
          gas: input.gas as bigint | undefined,
          gasPrice: input.gasPrice as bigint | undefined,
          maxFeePerGas: input.maxFeePerGas as bigint | undefined,
          maxPriorityFeePerGas: input.maxPriorityFeePerGas as bigint | undefined
        });
      }
    }
  ];
}

export function normalizeSignTransaction(input: unknown): TransactionSerializable {
  const transaction = normalizeTransactionQuantities(requireObjectBody<Record<string, unknown>>(input));
  if (transaction.data !== undefined) transaction.data = optionalHex(transaction.data, 'transaction.data');
  if (transaction.to !== undefined && typeof transaction.to !== 'string') throw new WalletError('BAD_REQUEST', 'transaction.to must be an address');
  return transaction as TransactionSerializable;
}
