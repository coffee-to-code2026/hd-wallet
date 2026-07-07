import type { RouteDefinition } from '../server/http';
import { createAccountRoutes } from './accounts';
import { createActivityRoutes } from './activity';
import { createApprovalRoutes } from './approvals';
import { createAuthRoutes } from './auth';
import { createEventRoutes } from './events';
import { createChainRoutes } from './chain';
import { createHealthRoutes } from './health';
import { createPolicyRoutes } from './policy';
import { createRpcRoutes } from './rpc';
import { createSignRoutes } from './sign';
import { createTokenRoutes } from './tokens';

export function createRoutes(): RouteDefinition[] {
  return [
    ...createHealthRoutes(),
    ...createAuthRoutes(),
    ...createAccountRoutes(),
    ...createChainRoutes(),
    ...createTokenRoutes(),
    ...createRpcRoutes(),
    ...createActivityRoutes(),
    ...createSignRoutes(),
    ...createApprovalRoutes(),
    ...createPolicyRoutes(),
    ...createEventRoutes()
  ];
}
