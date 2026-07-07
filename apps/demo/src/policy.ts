import {
  WALLET_POLICY_ACTIONS,
  WALLET_POLICY_RISK_LEVELS,
  cloneWalletPolicyAdminState,
  createSerializablePolicyEngine,
  evaluateSerializablePolicy,
  normalizeSerializableWalletPolicyRule,
  parseWalletPolicyAdminState,
  serializablePolicyRuleToWalletRule,
  type SerializableWalletPolicyRule,
  type WalletPolicyAdminState
} from '@hd-wallet/wallet-service';
import type { WalletPolicyEngine } from '@hd-wallet/shared';

export type DemoPolicyRuleConfig = SerializableWalletPolicyRule;
export type DemoPolicyState = WalletPolicyAdminState;

const POLICY_KEY = 'hd-wallet-demo-policy';

export const DEMO_POLICY_ACTIONS = WALLET_POLICY_ACTIONS;
export const DEMO_POLICY_RISK_LEVELS = WALLET_POLICY_RISK_LEVELS;
export const normalizeDemoPolicyRule = normalizeSerializableWalletPolicyRule;
export const demoPolicyRuleToWalletRule = serializablePolicyRuleToWalletRule;
export { evaluateSerializablePolicy as evaluateDemoPolicy };

function hasStorage(): boolean {
  return typeof globalThis.localStorage !== 'undefined';
}

function readJson<T>(key: string, fallback: T): T {
  if (!hasStorage()) return fallback;
  try {
    const value = globalThis.localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  if (!hasStorage()) return;
  globalThis.localStorage.setItem(key, JSON.stringify(value));
}

export const demoPolicyRegistry = {
  state: parseWalletPolicyAdminState(readJson<unknown>(POLICY_KEY, { enabled: false, rules: [] })),
  listeners: new Set<() => void>(),

  snapshot(): DemoPolicyState {
    return cloneWalletPolicyAdminState(this.state);
  },

  setEnabled(enabled: boolean): void {
    this.state.enabled = enabled;
    this.persist();
  },

  saveRule(input: DemoPolicyRuleConfig): DemoPolicyRuleConfig {
    const rule = normalizeSerializableWalletPolicyRule(input);
    const existing = this.state.rules.findIndex((candidate) => candidate.id === rule.id);
    if (existing >= 0) this.state.rules.splice(existing, 1, rule);
    else this.state.rules.push(rule);
    this.persist();
    return { ...rule };
  },

  removeRule(ruleId: string): void {
    const index = this.state.rules.findIndex((rule) => rule.id === ruleId);
    if (index < 0) throw new Error('Policy rule not found.');
    this.state.rules.splice(index, 1);
    this.persist();
  },

  reset(): void {
    this.state = { enabled: false, rules: [] };
    this.persist();
  },

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  },

  persist(): void {
    writeJson(POLICY_KEY, this.state);
    for (const listener of this.listeners) listener();
  }
};

export const demoPolicyEngine: WalletPolicyEngine = createSerializablePolicyEngine(() => demoPolicyRegistry.snapshot());
