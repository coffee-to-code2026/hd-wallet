import type { RouteDefinition } from '../server/http';
import { writeSse } from '../server/http';

export function createEventRoutes(): RouteDefinition[] {
  return [
    {
      method: 'GET',
      path: '/events',
      handler: ({ request, response, runtime }) => {
        response.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store',
          connection: 'keep-alive'
        });
        response.write(': hd-wallet-local-service events\n\n');

        const unsubscribeWallet = runtime.service.events.subscribe((event) => {
          writeSse(response, 'wallet-event', { type: 'wallet-event', event });
        });
        const unsubscribeApproval = runtime.approval.subscribe((approvalRequest) => {
          writeSse(response, 'approval-request', { type: 'approval-request', request: approvalRequest });
        });

        const heartbeat = setInterval(() => {
          response.write(': heartbeat\n\n');
        }, 25_000);

        const cleanup = () => {
          clearInterval(heartbeat);
          unsubscribeWallet();
          unsubscribeApproval();
        };
        request.on('close', cleanup);
        response.on('close', cleanup);

        return { __stream: true as const };
      }
    }
  ];
}
