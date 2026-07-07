import { WalletError } from '@hd-wallet/shared';
import {
  cloneWalletPolicyAdminState,
  normalizeSerializableWalletPolicyRule,
  parseSerializableWalletPolicyRule,
  parseWalletPolicyAdminState,
  type SerializableWalletPolicyRule,
  type WalletPolicyAdminState
} from '@hd-wallet/wallet-service';
import { persistLocalServicePolicy } from '../config';
import type { RouteDefinition } from '../server/http';

function bodyRecord(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new WalletError('BAD_REQUEST', 'Expected JSON object body');
  return body as Record<string, unknown>;
}

function ruleFromBody(body: unknown): SerializableWalletPolicyRule {
  try {
    return parseSerializableWalletPolicyRule(bodyRecord(body));
  } catch (error) {
    if (error instanceof WalletError) throw error;
    throw new WalletError('BAD_REQUEST', (error as { message?: string }).message ?? 'Invalid policy rule', { cause: error });
  }
}

function policyFromBody(body: unknown): WalletPolicyAdminState {
  try {
    return parseWalletPolicyAdminState(body);
  } catch (error) {
    if (error instanceof WalletError) throw error;
    throw new WalletError('BAD_REQUEST', (error as { message?: string }).message ?? 'Invalid policy state', { cause: error });
  }
}

function ruleIdFromPath(input: string): string {
  const id = decodeURIComponent(input).trim();
  if (!id) throw new WalletError('BAD_REQUEST', 'Policy rule id is required');
  return id;
}

function upsertRule(state: WalletPolicyAdminState, rule: SerializableWalletPolicyRule): WalletPolicyAdminState {
  const normalized = normalizeSerializableWalletPolicyRule(rule);
  return {
    ...state,
    rules: [
      ...state.rules.filter((candidate) => candidate.id !== normalized.id),
      normalized
    ]
  };
}

function replaceRule(state: WalletPolicyAdminState, ruleId: string, rule: SerializableWalletPolicyRule): WalletPolicyAdminState {
  if (!state.rules.some((candidate) => candidate.id === ruleId)) throw new WalletError('NO_SUCH_ACCOUNT', 'Policy rule not found');
  const normalized = normalizeSerializableWalletPolicyRule({ ...rule, id: ruleId });
  return {
    ...state,
    rules: state.rules.map((candidate) => candidate.id === ruleId ? normalized : candidate)
  };
}

function removeRule(state: WalletPolicyAdminState, ruleId: string): WalletPolicyAdminState {
  if (!state.rules.some((candidate) => candidate.id === ruleId)) throw new WalletError('NO_SUCH_ACCOUNT', 'Policy rule not found');
  return {
    ...state,
    rules: state.rules.filter((candidate) => candidate.id !== ruleId)
  };
}

export function createPolicyRoutes(): RouteDefinition[] {
  return [
    {
      method: 'GET',
      path: '/policy',
      handler: ({ config }) => cloneWalletPolicyAdminState(config.policy)
    },
    {
      method: 'PUT',
      path: '/policy',
      handler: async ({ config, body }) => persistLocalServicePolicy(config, policyFromBody(body))
    },
    {
      method: 'PATCH',
      path: '/policy/enabled',
      handler: async ({ config, body }) => {
        const record = bodyRecord(body);
        if (typeof record.enabled !== 'boolean') throw new WalletError('BAD_REQUEST', 'enabled boolean is required');
        return persistLocalServicePolicy(config, { ...config.policy, enabled: record.enabled });
      }
    },
    {
      method: 'GET',
      path: /^\/policy\/rules\/(?<ruleId>[^/]+)$/,
      handler: ({ config, params }) => {
        const ruleId = ruleIdFromPath(params.ruleId);
        const rule = config.policy.rules.find((candidate) => candidate.id === ruleId);
        if (!rule) throw new WalletError('NO_SUCH_ACCOUNT', 'Policy rule not found');
        return rule;
      }
    },
    {
      method: 'POST',
      path: '/policy/rules',
      handler: async ({ config, body }) => persistLocalServicePolicy(config, upsertRule(config.policy, ruleFromBody(body)))
    },
    {
      method: 'PATCH',
      path: /^\/policy\/rules\/(?<ruleId>[^/]+)$/,
      handler: async ({ config, params, body }) => persistLocalServicePolicy(
        config,
        replaceRule(config.policy, ruleIdFromPath(params.ruleId), ruleFromBody(body))
      )
    },
    {
      method: 'DELETE',
      path: /^\/policy\/rules\/(?<ruleId>[^/]+)$/,
      handler: async ({ config, params }) => persistLocalServicePolicy(config, removeRule(config.policy, ruleIdFromPath(params.ruleId)))
    }
  ];
}
