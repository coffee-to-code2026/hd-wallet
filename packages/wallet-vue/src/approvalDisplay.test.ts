import { describe, expect, it } from 'vitest';
import type { SignTransactionApprovalRequest } from '@hd-wallet/shared';
import {
  buildTransactionReviewRows,
  formatBalanceChange,
  formatPermissionApproval,
  formatRiskAmount,
  shortAddress,
  uniqueWarnings
} from './approvalDisplay';

const account = {
  id: 'account-1',
  name: 'Account 1',
  address: '0x0000000000000000000000000000000000000001' as `0x${string}`,
  type: 'hd' as const
};

describe('approval display helpers', () => {
  it('formats addresses and warnings for compact approval UI', () => {
    expect(shortAddress('0x1111111111111111111111111111111111111111')).toBe('0x1111…1111');
    expect(uniqueWarnings(['  Check spender ', 'Check spender', undefined, ''])).toEqual(['Check spender']);
  });

  it('builds structured transaction review rows from risk metadata', () => {
    const request: SignTransactionApprovalRequest = {
      id: 'approval-1',
      kind: 'signTransaction',
      account,
      createdAt: 1,
      expiresAt: 60_001,
      context: {
        name: 'Demo dApp',
        origin: 'https://example.test'
      },
      payload: {
        transaction: {
          to: '0x2222222222222222222222222222222222222222',
          value: 123n,
          data: '0x095ea7b3'
        } as never,
        risk: {
          level: 'high',
          kind: 'erc20Approve',
          summary: 'Unlimited ERC20 approval',
          contract: '0x2222222222222222222222222222222222222222',
          spender: '0x3333333333333333333333333333333333333333',
          amount: `${(1n << 256n) - 1n}`,
          unlimited: true,
          selector: '0x095ea7b3',
          warnings: ['Unlimited approval']
        }
      }
    };

    expect(formatRiskAmount(request.payload.risk!)).toBe('Unlimited');
    expect(buildTransactionReviewRows(request)).toEqual(expect.arrayContaining([
      { label: 'App', value: 'Demo dApp' },
      { label: 'Origin', value: 'https://example.test' },
      { label: 'Action', value: 'ERC20 approval' },
      { label: 'Permission', value: 'Unlimited' },
      {
        label: 'Spender',
        value: '0x3333…3333',
        title: '0x3333333333333333333333333333333333333333',
        mono: true
      }
    ]));
  });

  it('formats simulation balance changes and permission previews', () => {
    expect(formatBalanceChange({
      address: '0x1111111111111111111111111111111111111111',
      asset: 'erc20',
      direction: 'out',
      amount: '10',
      symbol: 'MOCK'
    })).toBe('-10 MOCK');

    expect(formatPermissionApproval({
      spender: '0x3333333333333333333333333333333333333333',
      amount: '500',
      token: {
        chainId: 97,
        address: '0x2222222222222222222222222222222222222222',
        symbol: 'MOCK',
        decimals: 18
      }
    })).toBe('500 MOCK to 0x3333…3333');
  });
});
