import { WalletError } from '@hd-wallet/shared';
import type { WalletActivityKind, WalletActivityStatus } from '@hd-wallet/shared';
import type { RouteDefinition } from '../server/http';
import { requireObjectBody } from '../server/http';
import { optionalNumber, optionalString } from './chain';

function optionalActivityKind(value: unknown): WalletActivityKind | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new WalletError('BAD_REQUEST', 'kind must be a string');
  return value as WalletActivityKind;
}

function optionalActivityStatus(value: unknown): WalletActivityStatus | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new WalletError('BAD_REQUEST', 'status must be a string');
  return value as WalletActivityStatus;
}

export function createActivityRoutes(): RouteDefinition[] {
  return [
    {
      method: 'GET',
      path: '/activity',
      handler: ({ runtime, url }) => runtime.service.activity.list({
        accountId: optionalString(url.searchParams.get('accountId')),
        chainId: optionalNumber(url.searchParams.get('chainId') ? Number(url.searchParams.get('chainId')) : undefined, 'chainId'),
        kind: optionalActivityKind(url.searchParams.get('kind') ?? undefined),
        status: optionalActivityStatus(url.searchParams.get('status') ?? undefined),
        limit: optionalNumber(url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined, 'limit')
      })
    },
    {
      method: 'DELETE',
      path: '/activity',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ accountId?: unknown; chainId?: unknown }>(body);
        return runtime.service.activity.clear({
          accountId: optionalString(input.accountId),
          chainId: optionalNumber(input.chainId, 'chainId')
        });
      }
    }
  ];
}
