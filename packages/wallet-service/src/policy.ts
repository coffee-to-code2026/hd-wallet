import type {
  Erc20Token,
  WalletPolicyDecision,
  WalletPolicyEngine,
  WalletPolicyEngineInput,
  WalletTransactionRisk,
  WalletTransactionRiskLevel
} from '@hd-wallet/shared';
import type { TransactionSerializable } from 'viem';

export type WalletPolicyRule = {
  id: string;
  description?: string;
  effect: 'allow' | 'warn' | 'deny';
  origins?: string[];
  chains?: number[];
  actions?: WalletPolicyEngineInput['action'][];
  contracts?: `0x${string}`[];
  spendLimit?: {
    nativeWei?: bigint;
    erc20?: Array<{
      token?: `0x${string}`;
      symbol?: string;
      amount: bigint;
    }>;
  };
  riskLevels?: WalletTransactionRiskLevel[];
};

export type CreateLocalPolicyEngineOptions = {
  rules: WalletPolicyRule[];
  defaultDecision?: 'allow' | 'warn' | 'deny';
  defaultReason?: string;
};

const riskOrder: Record<WalletTransactionRiskLevel, number> = {
  low: 1,
  medium: 2,
  high: 3,
  unknown: 4
};

function normalizeAddress(address: `0x${string}` | undefined): `0x${string}` | undefined {
  return address?.toLowerCase() as `0x${string}` | undefined;
}

function includesAddress(list: `0x${string}`[] | undefined, address: `0x${string}` | undefined): boolean {
  if (!list?.length || !address) return false;
  const normalized = normalizeAddress(address);
  return list.some((candidate) => normalizeAddress(candidate) === normalized);
}

function transactionValue(transaction: TransactionSerializable | undefined): bigint {
  const value = transaction ? (transaction as Record<string, unknown>).value : undefined;
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  if (typeof value === 'string' && /^0x[0-9a-fA-F]+$/.test(value)) return BigInt(value);
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  return 0n;
}

function tokenSpendLimitExceeded(token: Erc20Token | undefined, amount: bigint | undefined, rule: WalletPolicyRule): boolean {
  if (!token || amount === undefined || !rule.spendLimit?.erc20?.length) return false;
  return rule.spendLimit.erc20.some((limit) => {
    const tokenMatches = limit.token
      ? normalizeAddress(limit.token) === normalizeAddress(token.address)
      : limit.symbol
        ? limit.symbol.toLowerCase() === token.symbol.toLowerCase()
        : true;
    return tokenMatches && amount > limit.amount;
  });
}

function ruleMatches(input: WalletPolicyEngineInput, rule: WalletPolicyRule): boolean {
  if (rule.actions?.length && !rule.actions.includes(input.action)) return false;
  if (rule.origins?.length && (!input.context?.origin || !rule.origins.includes(input.context.origin))) return false;
  if (rule.chains?.length && (input.chainId === undefined || !rule.chains.includes(input.chainId))) return false;
  if (rule.contracts?.length) {
    const to = normalizeAddress(input.transaction ? (input.transaction as Record<string, unknown>).to as `0x${string}` | undefined : undefined);
    const contract = normalizeAddress(input.risk?.contract);
    const token = normalizeAddress(input.token?.address);
    if (!includesAddress(rule.contracts, contract) && !includesAddress(rule.contracts, to) && !includesAddress(rule.contracts, token)) return false;
  }
  if (rule.riskLevels?.length && (!input.risk || !rule.riskLevels.includes(input.risk.level))) return false;
  if (rule.spendLimit?.nativeWei !== undefined && transactionValue(input.transaction) <= rule.spendLimit.nativeWei) return false;
  if (rule.spendLimit?.erc20?.length && !tokenSpendLimitExceeded(input.token, input.amount, rule)) return false;
  return true;
}

function mergeDecision(decision: WalletPolicyDecision, rule: WalletPolicyRule): WalletPolicyDecision {
  const warning = rule.description ?? rule.id;
  const matchedRuleIds = [...decision.matchedRuleIds, rule.id];
  if (rule.effect === 'deny') {
    return {
      allowed: false,
      level: 'deny',
      reason: warning,
      warnings: [...decision.warnings, warning],
      matchedRuleIds
    };
  }
  if (rule.effect === 'warn' && decision.level !== 'deny') {
    return {
      allowed: true,
      level: 'warn',
      reason: decision.reason,
      warnings: [...decision.warnings, warning],
      matchedRuleIds
    };
  }
  return {
    ...decision,
    matchedRuleIds
  };
}

export function createLocalPolicyEngine(options: CreateLocalPolicyEngineOptions): WalletPolicyEngine {
  return async (input) => {
    const defaultDecision = options.defaultDecision ?? 'allow';
    let decision: WalletPolicyDecision = {
      allowed: defaultDecision !== 'deny',
      level: defaultDecision,
      reason: defaultDecision === 'deny' ? options.defaultReason ?? 'Blocked by default wallet policy' : undefined,
      warnings: defaultDecision === 'warn' ? [options.defaultReason ?? 'Wallet policy requires extra review.'] : [],
      matchedRuleIds: []
    };

    for (const rule of options.rules) {
      if (ruleMatches(input, rule)) {
        decision = mergeDecision(decision, rule);
        if (!decision.allowed) break;
      }
    }

    return decision;
  };
}

export function riskLevelAtLeast(level: WalletTransactionRiskLevel, minimum: WalletTransactionRiskLevel): boolean {
  return riskOrder[level] >= riskOrder[minimum];
}

export function createRiskLevelPolicyRule(input: {
  id: string;
  minimum: WalletTransactionRiskLevel;
  effect: 'warn' | 'deny';
  description?: string;
}): WalletPolicyRule {
  return {
    id: input.id,
    effect: input.effect,
    description: input.description ?? `${input.effect === 'deny' ? 'Block' : 'Warn on'} ${input.minimum}+ transaction risk`,
    actions: ['signTransaction', 'sendTransaction', 'transferNative', 'transferToken'],
    riskLevels: (['low', 'medium', 'high', 'unknown'] as WalletTransactionRiskLevel[]).filter((level) => riskLevelAtLeast(level, input.minimum))
  };
}
