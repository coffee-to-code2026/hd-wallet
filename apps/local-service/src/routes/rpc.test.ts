import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { WalletError } from '@hd-wallet/shared';
import { JsonRpcProvider } from 'ethers';
import { createHttpServer } from '../server/http';
import { createRpcRoutes } from './rpc';

const servers: Server[] = [];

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

function createRpcServer(requestImpl: (input: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown> | unknown): Server {
  return createHttpServer({
    config: {
      host: '127.0.0.1',
      port: 0,
      token: 'token-123',
      allowedOrigins: ['http://127.0.0.1:5173']
    } as never,
    runtime: {
      service: {
        provider: {
          request: vi.fn(requestImpl)
        },
        events: {
          subscribe: () => () => undefined
        }
      },
      approval: {
        subscribe: () => () => undefined
      }
    } as never,
    routes: createRpcRoutes()
  });
}

async function rpc(baseUrl: string, body: unknown, token = 'token-123'): Promise<Response> {
  return fetch(`${baseUrl}/rpc?token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
}

describe('JSON-RPC route', () => {
  it('exposes provider requests as raw JSON-RPC over query-token auth', async () => {
    const server = createRpcServer(({ method, params }) => {
      expect(method).toBe('eth_chainId');
      expect(params).toEqual([]);
      return '0x61';
    });
    const baseUrl = await listen(server);

    const response = await rpc(baseUrl, { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ jsonrpc: '2.0', id: 1, result: '0x61' });
  });



  it('works with ethers JsonRpcProvider against /rpc query-token URL', async () => {
    const server = createRpcServer(({ method }) => {
      if (method === 'eth_chainId') return '0x61';
      return null;
    });
    const baseUrl = await listen(server);
    const provider = new JsonRpcProvider(`${baseUrl}/rpc?token=token-123`, 97, { staticNetwork: true });

    await expect(provider.send('eth_chainId', [])).resolves.toBe('0x61');
    provider.destroy();
  });

  it('supports JSON-RPC batch requests', async () => {
    const server = createRpcServer(({ method }) => method === 'eth_chainId' ? '0x61' : '97');
    const baseUrl = await listen(server);

    const response = await rpc(baseUrl, [
      { jsonrpc: '2.0', id: 'a', method: 'eth_chainId', params: [] },
      { jsonrpc: '2.0', id: 'b', method: 'net_version', params: [] }
    ]);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      { jsonrpc: '2.0', id: 'a', result: '0x61' },
      { jsonrpc: '2.0', id: 'b', result: '97' }
    ]);
  });

  it('maps wallet errors to JSON-RPC errors', async () => {
    const server = createRpcServer(() => {
      throw new WalletError('LOCKED', 'Wallet is locked');
    });
    const baseUrl = await listen(server);

    const response = await rpc(baseUrl, { jsonrpc: '2.0', id: 9, method: 'eth_accounts', params: [] });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      jsonrpc: '2.0',
      id: 9,
      error: {
        code: -32000,
        message: 'Wallet is locked',
        data: { code: 'LOCKED' }
      }
    });
  });

  it('rejects missing JSON-RPC query token before reaching the route', async () => {
    const server = createRpcServer(() => '0x61');
    const baseUrl = await listen(server);

    const response = await fetch(`${baseUrl}/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] })
    });

    expect(response.status).toBe(401);
  });
});
