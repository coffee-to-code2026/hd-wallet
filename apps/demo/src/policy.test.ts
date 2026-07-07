import { describe, expect, it } from 'vitest';
import type { PublicAccount, WalletPolicyEngineInput } from '@hd-wallet/shared';
import { demoPolicyRuleToWalletRule, evaluateDemoPolicy, normalizeDemoPolicyRule } from './policy';

const account: PublicAccount = {
  id: 'account-1',
  name: 'Account 1',
  address: '0x00000000000000000000000000000000000000aa',
  type: 'hd'
};

const baseInput: WalletPolicyEngineInput = {
  action: 'sendTransaction',
  account,
  chainId: 1,
  context: { origin: 'https://app.example' },
  risk: {
    level: 'high',
    kind: 'erc20Approve',
    summary: 'Unlimited ERC20 approval',
    warnings: []
  }
};

describe('demo policy registry helpers', () => {
  it('keeps disabled policy out of approval payloads', async () => {
    await expect(evaluateDemoPolicy({
      enabled: false,
      rules: [{ id: 'warn-high', effect: 'warn', riskLevels: ['high'] }]
    }, baseInput)).resolves.toBeUndefined();
  });

  it('returns warn decisions only when an enabled rule matches', async () => {
    await expect(evaluateDemoPolicy({
      enabled: true,
      rules: [{ id: 'warn-high', effect: 'warn', riskLevels: ['high'], actions: ['sendTransaction'] }]
    }, baseInput)).resolves.toMatchObject({
      allowed: true,
      level: 'warn',
      matchedRuleIds: ['warn-high']
    });

    await expect(evaluateDemoPolicy({
      enabled: true,
      rules: [{ id: 'warn-token', effect: 'warn', actions: ['transferToken'] }]
    }, baseInput)).resolves.toBeUndefined();
  });

  it('normalizes persisted string amounts into wallet policy bigint limits', () => {
    const rule = demoPolicyRuleToWalletRule(normalizeDemoPolicyRule({
      id: 'limit-usdc',
      effect: 'deny',
      actions: ['transferToken'],
      nativeWei: '1000000000000000000',
      erc20SpendLimits: [{ symbol: 'usdc', amount: '1000000' }]
    }));

    expect(rule.spendLimit?.nativeWei).toBe(1000000000000000000n);
    expect(rule.spendLimit?.erc20?.[0]).toEqual({ symbol: 'USDC', amount: 1000000n });
  });
});
