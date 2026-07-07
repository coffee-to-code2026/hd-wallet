import { WalletError } from '@hd-wallet/shared';
import type { RouteDefinition } from '../server/http';
import { requireObjectBody } from '../server/http';

type HexAddress = `0x${string}`;

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new WalletError('BAD_REQUEST', `${field} is required`);
  return value;
}

function requireHexAddress(value: unknown, field: string): HexAddress {
  return requireString(value, field) as HexAddress;
}

function boolQuery(value: string | null): boolean | undefined {
  if (value === null) return undefined;
  return value === 'true' || value === '1';
}

export function createAccountRoutes(): RouteDefinition[] {
  return [
    {
      method: 'GET',
      path: '/accounts',
      handler: ({ runtime, url }) => runtime.service.accounts.listAccounts({ includeHidden: boolQuery(url.searchParams.get('includeHidden')) })
    },
    {
      method: 'GET',
      path: '/accounts/selected',
      handler: ({ runtime }) => runtime.service.accounts.selectedAccount()
    },
    {
      method: 'POST',
      path: '/accounts/select',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ accountId?: unknown }>(body);
        return runtime.service.accounts.selectAccount({ accountId: requireString(input.accountId, 'accountId') });
      }
    },
    {
      method: 'POST',
      path: '/accounts/hd',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ name?: unknown }>(body);
        return runtime.service.accounts.createHdAccount({ name: optionalString(input.name) });
      }
    },
    {
      method: 'POST',
      path: '/accounts/import-private-key',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ privateKey?: unknown; name?: unknown }>(body);
        return runtime.service.accounts.importPrivateKey({
          privateKey: requireString(input.privateKey, 'privateKey'),
          name: optionalString(input.name)
        });
      }
    },
    {
      method: 'POST',
      path: '/accounts/watch',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ address?: unknown; name?: unknown }>(body);
        return runtime.service.accounts.addWatchAccount({
          address: requireHexAddress(input.address, 'address'),
          name: optionalString(input.name)
        });
      }
    },
    {
      method: 'POST',
      path: '/accounts/hardware',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ address?: unknown; name?: unknown; device?: unknown; path?: unknown; xpub?: unknown }>(body);
        return runtime.service.accounts.addHardwareAccount({
          address: requireHexAddress(input.address, 'address'),
          device: requireString(input.device, 'device'),
          name: optionalString(input.name),
          path: optionalString(input.path),
          xpub: optionalString(input.xpub)
        });
      }
    },
    {
      method: 'POST',
      path: '/accounts/agent',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ address?: unknown; name?: unknown; agentId?: unknown; policyId?: unknown }>(body);
        return runtime.service.accounts.addAgentAccount({
          address: requireHexAddress(input.address, 'address'),
          agentId: requireString(input.agentId, 'agentId'),
          name: optionalString(input.name),
          policyId: optionalString(input.policyId)
        });
      }
    },
    {
      method: 'PATCH',
      path: /^\/accounts\/(?<accountId>[^/]+)\/name$/,
      handler: ({ runtime, params, body }) => {
        const input = requireObjectBody<{ name?: unknown }>(body);
        return runtime.service.accounts.renameAccount({ accountId: params.accountId, name: requireString(input.name, 'name') });
      }
    },
    {
      method: 'PATCH',
      path: /^\/accounts\/(?<accountId>[^/]+)\/hidden$/,
      handler: ({ runtime, params, body }) => {
        const input = requireObjectBody<{ hidden?: unknown }>(body);
        if (typeof input.hidden !== 'boolean') throw new WalletError('BAD_REQUEST', 'hidden is required');
        return runtime.service.accounts.hideAccount({ accountId: params.accountId, hidden: input.hidden });
      }
    },
    {
      method: 'DELETE',
      path: /^\/accounts\/imported\/(?<accountId>[^/]+)$/,
      handler: ({ runtime, params, body }) => {
        const input = requireObjectBody<{ password?: unknown }>(body);
        return runtime.service.accounts.removeImportedAccount({ accountId: params.accountId, password: requireString(input.password, 'password') });
      }
    },
    {
      method: 'DELETE',
      path: /^\/accounts\/watch\/(?<accountId>[^/]+)$/,
      handler: ({ runtime, params }) => runtime.service.accounts.removeWatchAccount({ accountId: params.accountId })
    },
    {
      method: 'DELETE',
      path: /^\/accounts\/hardware\/(?<accountId>[^/]+)$/,
      handler: ({ runtime, params }) => runtime.service.accounts.removeHardwareAccount({ accountId: params.accountId })
    },
    {
      method: 'DELETE',
      path: /^\/accounts\/agent\/(?<accountId>[^/]+)$/,
      handler: ({ runtime, params }) => runtime.service.accounts.removeAgentAccount({ accountId: params.accountId })
    },
    {
      method: 'POST',
      path: '/accounts/export-private-key',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ accountId?: unknown; password?: unknown }>(body);
        return runtime.service.accounts.exportPrivateKey({
          accountId: requireString(input.accountId, 'accountId'),
          password: requireString(input.password, 'password')
        });
      }
    },
    {
      method: 'POST',
      path: '/accounts/discover-hd',
      handler: ({ runtime, body }) => runtime.service.accounts.discoverHdAccounts(requireObjectBody(body))
    },
    {
      method: 'POST',
      path: '/accounts/recover-hd',
      handler: ({ runtime, body }) => {
        const input = requireObjectBody<{ hdIndexes?: unknown }>(body);
        if (!Array.isArray(input.hdIndexes) || input.hdIndexes.some((index) => !Number.isInteger(index))) {
          throw new WalletError('BAD_REQUEST', 'hdIndexes must be an integer array');
        }
        return runtime.service.accounts.recoverHdAccounts({ hdIndexes: input.hdIndexes as number[] });
      }
    }
  ];
}
