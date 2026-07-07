import type { RouteDefinition } from '../server/http';
import { LOCAL_SERVICE_VERSION } from '../config';

export function createHealthRoutes(): RouteDefinition[] {
  return [
    {
      method: 'GET',
      path: '/health',
      handler: () => ({ status: 'ok', service: 'hd-wallet-local-service', uptimeSeconds: process.uptime() })
    },
    {
      method: 'GET',
      path: '/version',
      handler: ({ config }) => ({
        name: '@hd-wallet/local-service',
        version: LOCAL_SERVICE_VERSION,
        host: config.host,
        port: config.port
      })
    }
  ];
}
