import type { ApiResult } from './index';

export type WalletLocalIpcRequest = {
  method: string;
  path: string;
  body?: unknown;
};

export type WalletLocalIpcTransport = {
  request(request: WalletLocalIpcRequest): Promise<ApiResult<unknown> | unknown>;
};

export function createWalletLocalIpcFetch(transport: WalletLocalIpcTransport): typeof fetch {
  return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.toString());
    const body = typeof init.body === 'string' && init.body ? JSON.parse(init.body) : undefined;
    const result = await transport.request({
      method: init.method ?? 'GET',
      path: `${url.pathname}${url.search}`,
      body
    });
    const envelope = result && typeof result === 'object' && 'ok' in result
      ? result
      : { ok: true, data: result };
    return new Response(JSON.stringify(envelope), {
      status: envelope.ok ? 200 : 400,
      headers: { 'content-type': 'application/json' }
    });
  }) as typeof fetch;
}
