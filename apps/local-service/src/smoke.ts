import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { Readable } from 'node:stream';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TOKEN = 'smoke_token_abcdefghijklmnopqrstuvwxyz123456';
let currentToken = TOKEN;

type ApiResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

function randomPort(): number {
  return 39000 + Math.floor(Math.random() * 5000);
}

function startMockRpc(chainId: number): Promise<{ url: string; close(): Promise<void> }> {
  return new Promise((resolve, reject) => {
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => {
        body += chunk.toString('utf8');
      });
      request.on('end', () => {
        try {
          const payload = body ? JSON.parse(body) as { id?: unknown; method?: string } : {};
          const result = payload.method === 'eth_chainId'
            ? `0x${chainId.toString(16)}`
            : '0x0';
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ jsonrpc: '2.0', id: payload.id ?? 1, result }));
        } catch {
          response.writeHead(400, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
        }
      });
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('mock RPC failed to bind to a TCP port'));
        return;
      }
      resolve({
        url: `http://127.0.0.1:${address.port}`,
        close: () => closeServer(server)
      });
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function waitForReady(child: ChildProcessByStdio<null, Readable, Readable>, timeoutMs = 8_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('local-service smoke timed out waiting for startup')), timeoutMs);
    const onData = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      process.stdout.write(text);
      if (text.includes('HD Wallet local-service listening')) {
        clearTimeout(timer);
        child.stdout.off('data', onData);
        resolve();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (chunk) => process.stderr.write(chunk));
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`local-service exited before readiness, code ${code ?? 'null'}`));
    });
  });
}

async function request<T>(baseUrl: string, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${currentToken}`,
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...init.headers
    }
  });
  const result = await response.json() as ApiResult<T>;
  if (!result.ok) throw new Error(`${path} failed: ${result.error.code} ${result.error.message}`);
  return result.data;
}


async function waitForWebSocketEvent(baseUrl: string): Promise<void> {
  if (!globalThis.WebSocket) return;
  const url = new URL('/events', baseUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('token', currentToken);
  await new Promise<void>((resolve, reject) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('websocket event smoke timed out'));
    }, 4_000);
    socket.onmessage = (event) => {
      const data = JSON.parse(String(event.data)) as { type?: string };
      if (data.type === 'approval-request' || data.type === 'wallet-event' || data.type === 'service-status') {
        clearTimeout(timer);
        socket.close();
        resolve();
      }
    };
    socket.onerror = () => {
      clearTimeout(timer);
      reject(new Error('websocket event smoke failed'));
    };
  });
}

async function main(): Promise<void> {
  const port = randomPort();
  const vaultDir = await mkdtemp(join(tmpdir(), 'hd-wallet-local-smoke-'));
  const rpc = await startMockRpc(31337);
  const indexFile = fileURLToPath(import.meta.url).replace(/smoke\.js$/, 'index.js');
  const child = spawn(process.execPath, [
    indexFile,
    '--port', String(port),
    '--vault-dir', vaultDir,
    '--token', TOKEN
  ], {
    env: { ...process.env, NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  try {
    await waitForReady(child);
    const baseUrl = `http://127.0.0.1:${port}`;
    const health = await (await fetch(`${baseUrl}/health`)).json() as ApiResult<{ status: string }>;
    if (!health.ok || health.data.status !== 'ok') throw new Error('health check failed');

    const stateBefore = await request<{ initialized: boolean; unlocked: boolean }>(baseUrl, '/auth/state');
    if (stateBefore.initialized || stateBefore.unlocked) throw new Error('fresh smoke vault should start uninitialized and locked');

    const rotated = await request<{ token: string }>(baseUrl, '/auth/token/rotate', { method: 'POST', body: '{}' });
    if (!rotated.token || rotated.token === currentToken) throw new Error('token rotation did not return a new token');
    currentToken = rotated.token;
    await waitForWebSocketEvent(baseUrl);
    await request(baseUrl, '/config/allowed-origins', {
      method: 'POST',
      body: JSON.stringify({ allowedOrigins: ['http://127.0.0.1:5173'] })
    });
    await request(baseUrl, '/chains', {
      method: 'POST',
      body: JSON.stringify({
        chainId: 31337,
        name: 'Localhost',
        rpcUrl: rpc.url,
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }
      })
    });
    const daemonConfig = await request<{ allowedOrigins: string[]; chains: Array<{ chainId: number }> }>(baseUrl, '/config');
    if (!daemonConfig.allowedOrigins.includes('http://127.0.0.1:5173')) throw new Error('allowed origin was not persisted in runtime config');
    if (!daemonConfig.chains.some((chain) => chain.chainId === 31337)) throw new Error('runtime chain was not persisted in config');

    await request(baseUrl, '/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password: 'password123', wordCount: 12 })
    });
    const accounts = await request<unknown[]>(baseUrl, '/accounts');
    if (!accounts.length) throw new Error('setup did not create an account');

    const rpcResponse = await fetch(`${baseUrl}/rpc?token=${encodeURIComponent(currentToken)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_accounts', params: [] })
    });
    const rpcResult = await rpcResponse.json() as { result?: unknown[]; error?: { message: string } };
    if (!Array.isArray(rpcResult.result) || !rpcResult.result.length) {
      throw new Error(`JSON-RPC smoke failed: ${rpcResult.error?.message ?? 'missing accounts result'}`);
    }

    await request(baseUrl, '/auth/lock', { method: 'POST', body: '{}' });
    await request(baseUrl, '/auth/unlock', { method: 'POST', body: JSON.stringify({ password: 'password123' }) });

    console.log('local-service smoke passed');
  } finally {
    child.kill('SIGTERM');
    await rpc.close();
    await rm(vaultDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
