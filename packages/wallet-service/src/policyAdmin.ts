import type {
  WalletPolicyAction,
  WalletPolicyDecision,
  WalletPolicyEngine,
  WalletPolicyEngineInput,
  WalletTransactionRiskLevel
} from '@hd-wallet/shared';
import { createLocalPolicyEngine, type WalletPolicyRule } from './policy';

export type SerializableWalletPolicyRule = {
  id: string;
  description?: string;
  effect: 'allow' | 'warn' | 'deny';
  origins?: string[];
  chains?: number[];
  actions?: WalletPolicyAction[];
  contracts?: `0x${string}`[];
  riskLevels?: WalletTransactionRiskLevel[];
  nativeWei?: string;
  erc20SpendLimits?: Array<{
    token?: `0x${string}`;
    symbol?: string;
    amount: string;
  }>;
};

export type WalletPolicyAdminState = {
  enabled: boolean;
  rules: SerializableWalletPolicyRule[];
};

export const WALLET_POLICY_ACTIONS: WalletPolicyAction[] = [
  'signMessage',
  'signTypedData',
  'signTransaction',
  'transferNative',
  'transferToken',
  'sendTransaction'
];

export const WALLET_POLICY_RISK_LEVELS: WalletTransactionRiskLevel[] = ['low', 'medium', 'high', 'unknown'];

export const EMPTY_WALLET_POLICY_ADMIN_STATE: WalletPolicyAdminState = {
  enabled: false,
  rules: []
};

function uniqueStrings(values: string[] | undefined): string[] | undefined {
  const next = Array.from(new Set((values ?? []).map((value) => value.trim()).filter(Boolean)));
  return next.length ? next : undefined;
}

function uniqueNumbers(values: number[] | undefined): number[] | undefined {
  const next = Array.from(new Set((values ?? []).filter((value) => Number.isInteger(value) && value > 0)));
  return next.length ? next : undefined;
}

function uniqueActions(values: WalletPolicyAction[] | undefined): WalletPolicyAction[] | undefined {
  const next = Array.from(new Set((values ?? []).filter((value): value is WalletPolicyAction => WALLET_POLICY_ACTIONS.includes(value))));
  return next.length ? next : undefined;
}

function uniqueRiskLevels(values: WalletTransactionRiskLevel[] | undefined): WalletTransactionRiskLevel[] | undefined {
  const next = Array.from(new Set((values ?? []).filter((value): value is WalletTransactionRiskLevel => WALLET_POLICY_RISK_LEVELS.includes(value))));
  return next.length ? next : undefined;
}

function normalizeAddress(value: string): `0x${string}` {
  const trimmed = value.trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(trimmed)) throw new Error('Policy contract/token must be a 20-byte EVM address.');
  return trimmed as `0x${string}`;
}

function normalizeAmount(value: string, field: string): string {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) throw new Error(`${field} must be an integer base-unit amount.`);
  return trimmed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function stringArray(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : undefined;
}

function numberArray(value: unknown): number[] | undefined {
  return Array.isArray(value) ? value.filter((entry): entry is number => typeof entry === 'number') : undefined;
}

export function normalizeSerializableWalletPolicyRule(input: SerializableWalletPolicyRule): SerializableWalletPolicyRule {
  const id = input.id.trim();
  if (!id) throw new Error('Policy rule id is required.');
  if (!['allow', 'warn', 'deny'].includes(input.effect)) throw new Error('Policy effect must be allow, warn, or deny.');

  const erc20SpendLimits = (input.erc20SpendLimits ?? [])
    .map((limit) => ({
      ...(limit.token ? { token: normalizeAddress(limit.token) } : {}),
      ...(limit.symbol?.trim() ? { symbol: limit.symbol.trim().toUpperCase() } : {}),
      amount: normalizeAmount(limit.amount, 'ERC20 spend limit')
    }))
    .filter((limit) => limit.token || limit.symbol);

  return {
    id,
    effect: input.effect,
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    ...(uniqueStrings(input.origins) ? { origins: uniqueStrings(input.origins) } : {}),
    ...(uniqueNumbers(input.chains) ? { chains: uniqueNumbers(input.chains) } : {}),
    ...(uniqueActions(input.actions) ? { actions: uniqueActions(input.actions) } : {}),
    ...(input.contracts?.length ? { contracts: input.contracts.map(normalizeAddress) } : {}),
    ...(uniqueRiskLevels(input.riskLevels) ? { riskLevels: uniqueRiskLevels(input.riskLevels) } : {}),
    ...(input.nativeWei?.trim() ? { nativeWei: normalizeAmount(input.nativeWei, 'Native spend limit') } : {}),
    ...(erc20SpendLimits.length ? { erc20SpendLimits } : {})
  };
}

export function parseSerializableWalletPolicyRule(input: unknown): SerializableWalletPolicyRule {
  if (!isRecord(input)) throw new Error('Policy rule must be an object.');
  if (typeof input.id !== 'string') throw new Error('Policy rule id is required.');
  if (input.effect !== 'allow' && input.effect !== 'warn' && input.effect !== 'deny') {
    throw new Error('Policy effect must be allow, warn, or deny.');
  }
  const erc20SpendLimits = Array.isArray(input.erc20SpendLimits)
    ? input.erc20SpendLimits.map((limit) => {
        if (!isRecord(limit) || typeof limit.amount !== 'string') throw new Error('ERC20 spend limit amount is required.');
        return {
          ...(typeof limit.token === 'string' ? { token: limit.token as `0x${string}` } : {}),
          ...(typeof limit.symbol === 'string' ? { symbol: limit.symbol } : {}),
          amount: limit.amount
        };
      })
    : undefined;
  return normalizeSerializableWalletPolicyRule({
    id: input.id,
    effect: input.effect,
    ...(typeof input.description === 'string' ? { description: input.description } : {}),
    ...(stringArray(input.origins) ? { origins: stringArray(input.origins) } : {}),
    ...(numberArray(input.chains) ? { chains: numberArray(input.chains) } : {}),
    ...(stringArray(input.actions) ? { actions: stringArray(input.actions) as WalletPolicyAction[] } : {}),
    ...(stringArray(input.contracts) ? { contracts: stringArray(input.contracts) as `0x${string}`[] } : {}),
    ...(stringArray(input.riskLevels) ? { riskLevels: stringArray(input.riskLevels) as WalletTransactionRiskLevel[] } : {}),
    ...(typeof input.nativeWei === 'string' ? { nativeWei: input.nativeWei } : {}),
    ...(erc20SpendLimits ? { erc20SpendLimits } : {})
  });
}

export function normalizeWalletPolicyAdminState(input: WalletPolicyAdminState): WalletPolicyAdminState {
  return {
    enabled: Boolean(input.enabled),
    rules: input.rules.map(normalizeSerializableWalletPolicyRule)
  };
}

export function parseWalletPolicyAdminState(input: unknown): WalletPolicyAdminState {
  if (!isRecord(input)) return { ...EMPTY_WALLET_POLICY_ADMIN_STATE, rules: [] };
  return normalizeWalletPolicyAdminState({
    enabled: Boolean(input.enabled),
    rules: Array.isArray(input.rules) ? input.rules.map(parseSerializableWalletPolicyRule) : []
  });
}

export function cloneWalletPolicyAdminState(state: WalletPolicyAdminState): WalletPolicyAdminState {
  return {
    enabled: state.enabled,
    rules: state.rules.map((rule) => ({
      ...rule,
      origins: rule.origins ? [...rule.origins] : undefined,
      chains: rule.chains ? [...rule.chains] : undefined,
      actions: rule.actions ? [...rule.actions] : undefined,
      contracts: rule.contracts ? [...rule.contracts] : undefined,
      riskLevels: rule.riskLevels ? [...rule.riskLevels] : undefined,
      erc20SpendLimits: rule.erc20SpendLimits?.map((limit) => ({ ...limit }))
    }))
  };
}

export function serializablePolicyRuleToWalletRule(input: SerializableWalletPolicyRule): WalletPolicyRule {
  const rule = normalizeSerializableWalletPolicyRule(input);
  return {
    id: rule.id,
    effect: rule.effect,
    ...(rule.description ? { description: rule.description } : {}),
    ...(rule.origins?.length ? { origins: rule.origins } : {}),
    ...(rule.chains?.length ? { chains: rule.chains } : {}),
    ...(rule.actions?.length ? { actions: rule.actions } : {}),
    ...(rule.contracts?.length ? { contracts: rule.contracts } : {}),
    ...(rule.riskLevels?.length ? { riskLevels: rule.riskLevels } : {}),
    ...((rule.nativeWei || rule.erc20SpendLimits?.length)
      ? {
          spendLimit: {
            ...(rule.nativeWei ? { nativeWei: BigInt(rule.nativeWei) } : {}),
            ...(rule.erc20SpendLimits?.length
              ? {
                  erc20: rule.erc20SpendLimits.map((limit) => ({
                    ...(limit.token ? { token: limit.token } : {}),
                    ...(limit.symbol ? { symbol: limit.symbol } : {}),
                    amount: BigInt(limit.amount)
                  }))
                }
              : {})
          }
        }
      : {})
  };
}

function shouldAttachDecision(decision: WalletPolicyDecision): boolean {
  return decision.level !== 'allow' || decision.matchedRuleIds.length > 0 || decision.warnings.length > 0;
}

export async function evaluateSerializablePolicy(
  state: WalletPolicyAdminState,
  input: WalletPolicyEngineInput
): Promise<WalletPolicyDecision | undefined> {
  if (!state.enabled || state.rules.length === 0) return undefined;
  const rules = state.rules.map(serializablePolicyRuleToWalletRule);
  const decision = await createLocalPolicyEngine({ rules })(input);
  if (!decision) return undefined;
  return shouldAttachDecision(decision) ? decision : undefined;
}

export function createSerializablePolicyEngine(getState: () => WalletPolicyAdminState): WalletPolicyEngine {
  return (input) => evaluateSerializablePolicy(cloneWalletPolicyAdminState(getState()), input);
}
