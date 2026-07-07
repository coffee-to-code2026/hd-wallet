import { WalletError } from '@hd-wallet/shared';
import type { Erc20Token } from '@hd-wallet/shared';
import type { RouteDefinition } from '../server/http';
import { requireObjectBody } from '../server/http';
import { optionalNumber, optionalString, parseQuantity, requireHexAddress, requireString } from './chain';

function tokenFromInput(input: unknown): Erc20Token {
  const token = requireObjectBody<Record<string, unknown>>(input);
  if (!Number.isInteger(token.decimals)) throw new WalletError('BAD_REQUEST', 'token.decimals is required');
  return {
    address: requireHexAddress(token.address, 'token.address'),
    symbol: requireString(token.symbol, 'token.symbol'),
    decimals: Number(token.decimals),
    chainId: optionalNumber(token.chainId, 'token.chainId'),
    name: optionalString(token.name)
  };
}

export function createTokenRoutes(): RouteDefinition[] {
  return [
    {
      method: 'POST',
      path: '/tokens/balance',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ accountId?: unknown; token?: unknown }>(body);
        return runtime.service.tokens.getBalance({
          accountId: optionalString(input.accountId),
          token: tokenFromInput(input.token)
        });
      }
    },
    {
      method: 'POST',
      path: '/tokens/transfer',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<Record<string, unknown>>(body);
        return runtime.service.tokens.transfer({
          accountId: optionalString(input.accountId),
          token: tokenFromInput(input.token),
          to: requireHexAddress(input.to, 'to'),
          amount: parseQuantity(input.amount, 'amount'),
          chainId: optionalNumber(input.chainId, 'chainId'),
          nonce: optionalNumber(input.nonce, 'nonce'),
          gas: input.gas === undefined ? undefined : parseQuantity(input.gas, 'gas'),
          gasPrice: input.gasPrice === undefined ? undefined : parseQuantity(input.gasPrice, 'gasPrice'),
          maxFeePerGas: input.maxFeePerGas === undefined ? undefined : parseQuantity(input.maxFeePerGas, 'maxFeePerGas'),
          maxPriorityFeePerGas: input.maxPriorityFeePerGas === undefined ? undefined : parseQuantity(input.maxPriorityFeePerGas, 'maxPriorityFeePerGas')
        });
      }
    }
  ];
}
