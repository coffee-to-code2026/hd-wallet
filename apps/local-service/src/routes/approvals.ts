import { WalletError } from '@hd-wallet/shared';
import type { RouteDefinition } from '../server/http';

export function createApprovalRoutes(): RouteDefinition[] {
  return [
    {
      method: 'GET',
      path: '/approvals/current',
      handler: ({ runtime }) => runtime.approval.getCurrentRequest()
    },
    {
      method: 'POST',
      path: /^\/approvals\/(?<requestId>[^/]+)\/approve$/,
      handler: ({ runtime, params }) => {
        if (!runtime.approval.approve(params.requestId)) throw new WalletError('NO_SUCH_ACCOUNT', 'Approval request not found');
        return { ok: true };
      }
    },
    {
      method: 'POST',
      path: /^\/approvals\/(?<requestId>[^/]+)\/reject$/,
      handler: ({ runtime, params }) => {
        if (!runtime.approval.reject(params.requestId)) throw new WalletError('NO_SUCH_ACCOUNT', 'Approval request not found');
        return { ok: true };
      }
    }
  ];
}
