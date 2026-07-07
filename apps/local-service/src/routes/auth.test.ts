import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { RESET_DEVICE_CONFIRMATION, WalletError } from '@hd-wallet/shared';
import { createHttpServer } from '../server/http';
import { createAuthRoutes } from './auth';

const servers: Server[] = [];

function route(path: string) {
  const match = createAuthRoutes().find((candidate) => candidate.method === 'POST' && candidate.path === path);
  if (!match) throw new Error(`missing route ${path}`);
  return match;
}

function listen(server: Server): Promise<string> {
  servers.push(server);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      const address = server.address();
      if (!address || typeof address === 'string') reject(new Error('server did not expose a TCP address'));
      else resolve(`http://127.0.0.1:${address.port}`);
    });
  });
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map(close));
});

function createAuthServer(auth: Record<string, unknown>): Server {
  return createHttpServer({
    config: {
      host: '127.0.0.1',
      port: 0,
      token: 'token-123',
      allowedOrigins: ['http://127.0.0.1:5173']
    } as never,
    runtime: {
      service: {
        auth,
        events: {
          subscribe: () => () => undefined
        }
      },
      approval: {
        subscribe: () => () => undefined
      }
    } as never,
    routes: createAuthRoutes()
  });
}

async function post(baseUrl: string, path: string, body: unknown, token = 'token-123'): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify(body)
  });
}

describe('auth routes', () => {
  it('passes fresh password and confirmation to resetDevice', async () => {
    const resetDevice = vi.fn(async () => ({ ok: true as const }));
    const result = await route('/auth/reset').handler({
      body: { password: 'password-123', confirmation: RESET_DEVICE_CONFIRMATION },
      runtime: {
        service: {
          auth: { resetDevice }
        }
      }
    } as never);

    expect(result).toEqual({ ok: true });
    expect(resetDevice).toHaveBeenCalledWith({
      password: 'password-123',
      confirmation: RESET_DEVICE_CONFIRMATION
    });
  });

  it('requires password before backup mnemonic reveal', async () => {
    const peekMnemonicForBackup = vi.fn(async () => 'test test test test test test test test test test test junk');
    await expect(route('/auth/backup/peek').handler({
      body: {},
      runtime: {
        service: {
          auth: { peekMnemonicForBackup }
        }
      }
    } as never)).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const result = await route('/auth/backup/peek').handler({
      body: { password: 'password-123' },
      runtime: {
        service: {
          auth: { peekMnemonicForBackup }
        }
      }
    } as never);

    expect(result).toEqual({ mnemonic: 'test test test test test test test test test test test junk' });
    expect(peekMnemonicForBackup).toHaveBeenCalledWith({ password: 'password-123' });
  });

  it('passes current and new password to changePassword', async () => {
    const changePassword = vi.fn(async () => ({ ok: true as const }));
    await expect(route('/auth/change-password').handler({
      body: { currentPassword: 'password-123' },
      runtime: {
        service: {
          auth: { changePassword }
        }
      }
    } as never)).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const result = await route('/auth/change-password').handler({
      body: { currentPassword: 'password-123', newPassword: 'new-password-123' },
      runtime: {
        service: {
          auth: { changePassword }
        }
      }
    } as never);

    expect(result).toEqual({ ok: true });
    expect(changePassword).toHaveBeenCalledWith({
      currentPassword: 'password-123',
      newPassword: 'new-password-123'
    });
  });

  it('enforces bearer auth and fresh password shape over HTTP for backup peek', async () => {
    const peekMnemonicForBackup = vi.fn(async () => 'test test test test test test test test test test test junk');
    const server = createAuthServer({ peekMnemonicForBackup });
    const baseUrl = await listen(server);

    const unauthorized = await fetch(`${baseUrl}/auth/backup/peek`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'password-123' })
    });
    expect(unauthorized.status).toBe(401);
    expect(peekMnemonicForBackup).not.toHaveBeenCalled();

    const missingPassword = await post(baseUrl, '/auth/backup/peek', {});
    expect(missingPassword.status).toBe(400);
    await expect(missingPassword.json()).resolves.toMatchObject({
      ok: false,
      error: { code: 'BAD_REQUEST', message: 'password is required' }
    });

    const success = await post(baseUrl, '/auth/backup/peek', { password: 'password-123' });
    expect(success.status).toBe(200);
    await expect(success.json()).resolves.toEqual({
      ok: true,
      data: { mnemonic: 'test test test test test test test test test test test junk' }
    });
    expect(peekMnemonicForBackup).toHaveBeenCalledTimes(1);
    expect(peekMnemonicForBackup).toHaveBeenCalledWith({ password: 'password-123' });
  });

  it('maps reset fresh-password service failures and success over HTTP', async () => {
    const resetDevice = vi.fn(async (input: { password: string; confirmation: string }) => {
      if (input.password !== 'password-123') throw new WalletError('BAD_PASSWORD', 'Password is incorrect');
      return { ok: true as const };
    });
    const server = createAuthServer({ resetDevice });
    const baseUrl = await listen(server);

    const missingConfirmation = await post(baseUrl, '/auth/reset', { password: 'password-123' });
    expect(missingConfirmation.status).toBe(400);
    await expect(missingConfirmation.json()).resolves.toMatchObject({
      ok: false,
      error: { code: 'BAD_REQUEST', message: 'confirmation is required' }
    });

    const badPassword = await post(baseUrl, '/auth/reset', {
      password: 'wrong-password',
      confirmation: RESET_DEVICE_CONFIRMATION
    });
    expect(badPassword.status).toBe(400);
    await expect(badPassword.json()).resolves.toMatchObject({
      ok: false,
      error: { code: 'BAD_PASSWORD', message: 'Password is incorrect' }
    });

    const success = await post(baseUrl, '/auth/reset', {
      password: 'password-123',
      confirmation: RESET_DEVICE_CONFIRMATION
    });
    expect(success.status).toBe(200);
    await expect(success.json()).resolves.toEqual({ ok: true, data: { ok: true } });
    expect(resetDevice).toHaveBeenLastCalledWith({
      password: 'password-123',
      confirmation: RESET_DEVICE_CONFIRMATION
    });
  });

  it('maps change-password fresh-password failures and success over HTTP', async () => {
    const changePassword = vi.fn(async (input: { currentPassword: string; newPassword: string }) => {
      if (input.currentPassword !== 'password-123') throw new WalletError('BAD_PASSWORD', 'Password is incorrect');
      return { ok: true as const };
    });
    const server = createAuthServer({ changePassword });
    const baseUrl = await listen(server);

    const missingNewPassword = await post(baseUrl, '/auth/change-password', { currentPassword: 'password-123' });
    expect(missingNewPassword.status).toBe(400);
    await expect(missingNewPassword.json()).resolves.toMatchObject({
      ok: false,
      error: { code: 'BAD_REQUEST', message: 'newPassword is required' }
    });

    const badPassword = await post(baseUrl, '/auth/change-password', {
      currentPassword: 'wrong-password',
      newPassword: 'new-password-123'
    });
    expect(badPassword.status).toBe(400);
    await expect(badPassword.json()).resolves.toMatchObject({
      ok: false,
      error: { code: 'BAD_PASSWORD', message: 'Password is incorrect' }
    });

    const success = await post(baseUrl, '/auth/change-password', {
      currentPassword: 'password-123',
      newPassword: 'new-password-123'
    });
    expect(success.status).toBe(200);
    await expect(success.json()).resolves.toEqual({ ok: true, data: { ok: true } });
    expect(changePassword).toHaveBeenLastCalledWith({
      currentPassword: 'password-123',
      newPassword: 'new-password-123'
    });
  });
});
