import type { ApprovalRequest, WalletApprovalListener } from '@hd-wallet/shared';
import { describe, expect, it } from 'vitest';
import { attachApprovalUiAutoOpen } from './approval-ui';

function approvalRequest(id: string): ApprovalRequest {
  return {
    id,
    kind: 'signMessage',
    account: {
      id: 'account-1',
      name: 'Account 1',
      address: '0x0000000000000000000000000000000000000001',
      type: 'hd'
    },
    createdAt: 1,
    expiresAt: 60_001,
    payload: {
      message: 'hello'
    }
  };
}

function createApprovalEmitter() {
  const listeners = new Set<WalletApprovalListener>();
  return {
    approval: {
      subscribe(listener: WalletApprovalListener) {
        listeners.add(listener);
        listener(null);
        return () => listeners.delete(listener);
      }
    },
    emit(request: ApprovalRequest | null) {
      for (const listener of listeners) listener(request);
    }
  };
}

describe('approval UI auto-open', () => {
  it('opens configured UI once for each approval request', async () => {
    const emitter = createApprovalEmitter();
    const opened: string[] = [];
    const unsubscribe = attachApprovalUiAutoOpen({
      config: {
        approvalUiUrl: 'http://localhost:5173/',
        autoOpenApprovalUi: true
      },
      approval: emitter.approval,
      openUrl: (url) => {
        opened.push(url);
      }
    });

    emitter.emit(null);
    emitter.emit(approvalRequest('approval-1'));
    emitter.emit(approvalRequest('approval-1'));
    emitter.emit(approvalRequest('approval-2'));
    await Promise.resolve();

    expect(opened).toEqual(['http://localhost:5173/', 'http://localhost:5173/']);

    unsubscribe();
    emitter.emit(approvalRequest('approval-3'));
    await Promise.resolve();

    expect(opened).toEqual(['http://localhost:5173/', 'http://localhost:5173/']);
  });

  it('does not open without a URL or when disabled', async () => {
    const emitter = createApprovalEmitter();
    const opened: string[] = [];

    attachApprovalUiAutoOpen({
      config: {
        approvalUiUrl: 'http://localhost:5173/',
        autoOpenApprovalUi: false
      },
      approval: emitter.approval,
      openUrl: (url) => {
        opened.push(url);
      }
    });
    attachApprovalUiAutoOpen({
      config: {
        autoOpenApprovalUi: true
      },
      approval: emitter.approval,
      openUrl: (url) => {
        opened.push(url);
      }
    });

    emitter.emit(approvalRequest('approval-1'));
    await Promise.resolve();

    expect(opened).toEqual([]);
  });
});
