import { describe, expect, it, vi } from 'vitest';
import type { ApprovalRequest } from '@hd-wallet/shared';
import { createLocalApprovalController } from './approval';

const request = (id: string, expiresAt = Date.now() + 60_000): ApprovalRequest => ({
  id,
  kind: 'signMessage',
  account: {
    id: 'account-1',
    name: 'Account 1',
    address: '0x0000000000000000000000000000000000000001',
    type: 'hd'
  },
  createdAt: expiresAt - 60_000,
  expiresAt,
  payload: {
    message: 'hello'
  }
});

describe('LocalApprovalController', () => {
  it('queues approvals one at a time in FIFO order', async () => {
    const controller = createLocalApprovalController();
    const first = controller.request(request('first'));
    const second = controller.request(request('second'));

    expect(controller.getCurrentRequest()?.id).toBe('first');
    expect(controller.approve('first')).toBe(true);
    await expect(first).resolves.toEqual({ approved: true });

    expect(controller.getCurrentRequest()?.id).toBe('second');
    expect(controller.reject('second')).toBe(true);
    await expect(second).resolves.toEqual({ approved: false, reason: 'rejected' });
    expect(controller.getCurrentRequest()).toBeNull();
  });

  it('times out the active approval request', async () => {
    vi.useFakeTimers();
    try {
      let now = 1_000_000;
      vi.setSystemTime(now);
      const controller = createLocalApprovalController({ now: () => now });
      const pending = controller.request(request('timeout', now + 5_000));

      now += 5_001;
      vi.setSystemTime(now);
      await vi.advanceTimersByTimeAsync(5_001);

      await expect(pending).resolves.toEqual({ approved: false, reason: 'timeout' });
      expect(controller.getCurrentRequest()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
