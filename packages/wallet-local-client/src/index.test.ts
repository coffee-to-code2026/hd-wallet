import { describe, expect, it, vi } from 'vitest';
import { RESET_DEVICE_CONFIRMATION, WalletError } from '@hd-wallet/shared';
import { createWalletLocalClient, createWalletLocalIpcFetch, parseWalletLocalPairingUri } from './index';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('wallet-local-client', () => {
  it('sends bearer token and bigint-safe JSON requests', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, data: { hash: '0xabc', serializedTransaction: '0xdef' } }));
    const client = createWalletLocalClient({ baseUrl: 'http://127.0.0.1:37987/', token: 'token-123', fetch: fetchMock as never, autoConnectEvents: false });

    await client.chain.transferNative({
      to: '0x0000000000000000000000000000000000000001',
      value: 12n,
      gas: 21_000n
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:37987/chains/transfer-native');
    expect(init.headers).toMatchObject({ authorization: 'Bearer token-123', 'content-type': 'application/json' });
    expect(JSON.parse(init.body as string)).toMatchObject({ value: '12', gas: '21000' });
  });

  it('throws WalletError from local-service error envelopes', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      ok: false,
      error: { code: 'LOCKED_OUT', message: 'Too many attempts', retryAfterMs: 1000 }
    }, 429));
    const client = createWalletLocalClient({ baseUrl: 'http://127.0.0.1:37987', token: 'token-123', fetch: fetchMock as never, autoConnectEvents: false });

    await expect(client.auth.isUnlocked()).rejects.toMatchObject({
      name: 'WalletError',
      code: 'LOCKED_OUT',
      retryAfterMs: 1000
    } satisfies Partial<WalletError>);
  });

  it('maps auth state convenience methods to /auth/state', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      ok: true,
      data: { initialized: true, unlocked: true, backedUp: false, secureUnlockEnabled: true }
    }));
    const client = createWalletLocalClient({ baseUrl: 'http://127.0.0.1:37987', token: 'token-123', fetch: fetchMock as never, autoConnectEvents: false });

    await expect(client.auth.isInitialized()).resolves.toBe(true);
    await expect(client.auth.isSecureUnlockEnabled()).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('sends fresh password bodies for reset, password change, and backup reveal', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = init.body ? JSON.parse(init.body as string) : {};
      if (body.currentPassword) return jsonResponse({ ok: true, data: { ok: true } });
      if (body.confirmation) return jsonResponse({ ok: true, data: { ok: true } });
      return jsonResponse({ ok: true, data: { mnemonic: 'test test test test test test test test test test test junk' } });
    });
    const client = createWalletLocalClient({ baseUrl: 'http://127.0.0.1:37987', token: 'token-123', fetch: fetchMock as never, autoConnectEvents: false });

    await client.auth.resetDevice({ password: 'password-123', confirmation: RESET_DEVICE_CONFIRMATION });
    await client.auth.changePassword({ currentPassword: 'password-123', newPassword: 'new-password-123' });
    await expect(client.auth.peekMnemonicForBackup({ password: 'password-123' })).resolves.toContain('test test');

    expect(fetchMock.mock.calls.map((call) => [call[0], (call[1] as RequestInit).method, JSON.parse((call[1] as RequestInit).body as string)])).toEqual([
      [
        'http://127.0.0.1:37987/auth/reset',
        'POST',
        { password: 'password-123', confirmation: RESET_DEVICE_CONFIRMATION }
      ],
      [
        'http://127.0.0.1:37987/auth/change-password',
        'POST',
        { currentPassword: 'password-123', newPassword: 'new-password-123' }
      ],
      [
        'http://127.0.0.1:37987/auth/backup/peek',
        'POST',
        { password: 'password-123' }
      ]
    ]);
  });

  it('maps local chain deletion to DELETE /chains', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, data: { ok: true, selected: { chainId: 97 } } }));
    const client = createWalletLocalClient({ baseUrl: 'http://127.0.0.1:37987', token: 'token-123', fetch: fetchMock as never, autoConnectEvents: false });

    await expect(client.chain.removeChain({ chainId: 31337 })).resolves.toEqual({ ok: true, selected: { chainId: 97 } });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:37987/chains');
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(init.body as string)).toEqual({ chainId: 31337 });
  });

  it('revives bigint result fields from daemon JSON responses', async () => {
    const account = {
      id: 'account-1',
      name: 'Account 1',
      address: '0x0000000000000000000000000000000000000001' as `0x${string}`,
      type: 'hd' as const
    };
    const token = {
      chainId: 97,
      address: '0x0000000000000000000000000000000000000002' as `0x${string}`,
      symbol: 'TKN',
      decimals: 18
    };
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/chains/balance')) {
        return jsonResponse({ ok: true, data: { account, chainId: 97, balance: '1234567890000000000' } });
      }
      if (url.endsWith('/tokens/balance')) {
        return jsonResponse({ ok: true, data: { account, token, balance: '2500000000000000000' } });
      }
      if (url.endsWith('/tokens/transfer')) {
        return jsonResponse({ ok: true, data: { token, amount: '1000000000000000000', hash: '0xabc', serializedTransaction: '0xdef' } });
      }
      if (url.endsWith('/accounts/discover-hd')) {
        return jsonResponse({
          ok: true,
          data: {
            chainId: 97,
            startIndex: 0,
            scannedCount: 1,
            gapLimit: 1,
            maxScan: 1,
            stoppedBy: 'maxScan',
            candidates: [
              {
                hdIndex: 0,
                path: "m/44'/60'/0'/0/0",
                address: account.address,
                alreadyAdded: false,
                balance: '3000000000000000000',
                transactionCount: 1,
                used: true
              }
            ]
          }
        });
      }
      return jsonResponse({ ok: true, data: {} });
    });
    const client = createWalletLocalClient({ baseUrl: 'http://127.0.0.1:37987', token: 'token-123', fetch: fetchMock as never, autoConnectEvents: false });

    await expect(client.chain.getBalance()).resolves.toMatchObject({ balance: 1234567890000000000n });
    await expect(client.tokens.getBalance({ token })).resolves.toMatchObject({ balance: 2500000000000000000n });
    await expect(client.tokens.transfer({
      token,
      to: '0x0000000000000000000000000000000000000003',
      amount: 1000000000000000000n
    })).resolves.toMatchObject({ amount: 1000000000000000000n });
    await expect(client.accounts.discoverHdAccounts()).resolves.toMatchObject({
      candidates: [{ balance: 3000000000000000000n }]
    });
  });

  it('maps local policy admin helpers to daemon policy endpoints', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = init.body ? JSON.parse(init.body as string) : undefined;
      return jsonResponse({
        ok: true,
        data: init.method === 'GET' && !body
          ? { enabled: false, rules: [] }
          : { enabled: true, rules: [{ id: 'warn-high', effect: 'warn', riskLevels: ['high'] }] }
      });
    });
    const client = createWalletLocalClient({ baseUrl: 'http://127.0.0.1:37987', token: 'token-123', fetch: fetchMock as never, autoConnectEvents: false });

    await client.local.policy.get();
    await client.local.policy.setEnabled(true);
    await client.local.policy.saveRule({ id: 'warn-high', effect: 'warn', riskLevels: ['high'] });
    await client.local.policy.removeRule('warn-high');

    expect(fetchMock.mock.calls.map((call) => [call[0], (call[1] as RequestInit).method])).toEqual([
      ['http://127.0.0.1:37987/policy', 'GET'],
      ['http://127.0.0.1:37987/policy/enabled', 'PATCH'],
      ['http://127.0.0.1:37987/policy/rules', 'POST'],
      ['http://127.0.0.1:37987/policy/rules/warn-high', 'DELETE']
    ]);
  });

  it('updates the client token after daemon token rotation', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, data: { token: 'new_token_abcdefghijklmnopqrstuvwxyz123456', persistent: true } }));
    const client = createWalletLocalClient({ baseUrl: 'http://127.0.0.1:37987', token: 'old_token_abcdefghijklmnopqrstuvwxyz123456', fetch: fetchMock as never, autoConnectEvents: false });

    await expect(client.local.rotateToken()).resolves.toMatchObject({ token: 'new_token_abcdefghijklmnopqrstuvwxyz123456' });
    await client.local.pairingInfo();

    const first = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const second = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(first[1].headers).toMatchObject({ authorization: 'Bearer old_token_abcdefghijklmnopqrstuvwxyz123456' });
    expect(second[1].headers).toMatchObject({ authorization: 'Bearer new_token_abcdefghijklmnopqrstuvwxyz123456' });
  });

  it('supports IPC fetch adapter for non-HTTP hosts', async () => {
    const ipcFetch = createWalletLocalIpcFetch({
      async request(request) {
        expect(request).toMatchObject({ method: 'GET', path: '/auth/state' });
        return { initialized: true, unlocked: false, backedUp: false, secureUnlockEnabled: false };
      }
    });
    const client = createWalletLocalClient({ baseUrl: 'http://ipc.local', token: 'ipc-token', fetch: ipcFetch, autoConnectEvents: false });
    await expect(client.auth.isInitialized()).resolves.toBe(true);
  });

  it('parses daemon pairing URIs', () => {
    expect(parseWalletLocalPairingUri('hd-wallet://pair?baseUrl=http%3A%2F%2F127.0.0.1%3A37987&token=abc123456789012345678901234567890')).toEqual({
      baseUrl: 'http://127.0.0.1:37987',
      token: 'abc123456789012345678901234567890'
    });
    expect(() => parseWalletLocalPairingUri('https://example.com')).toThrow(/Invalid/);
  });
});
