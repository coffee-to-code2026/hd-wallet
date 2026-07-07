import { describe, expect, it, vi } from 'vitest';
import { BrowserProvider, FetchRequest, JsonRpcProvider } from 'ethers';
import type { WalletLocalClient } from '@hd-wallet/wallet-local-client';
import { createHdWalletEip1193Provider, createHdWalletEthersProvider, createHdWalletJsonRpcFetchRequest, createHdWalletJsonRpcProvider, createHdWalletJsonRpcUrl } from './index';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('ethers-adapter', () => {
  it('forwards EIP-1193 requests to the local-service provider endpoint', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true, data: '0x61' }));
    const provider = createHdWalletEip1193Provider({
      baseUrl: 'http://127.0.0.1:37987/',
      token: 'token-123',
      fetch: fetchMock as never,
      autoConnectEvents: false
    });

    await expect(provider.request<string>({ method: 'eth_chainId' })).resolves.toBe('0x61');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:37987/provider/request');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ authorization: 'Bearer token-123', 'content-type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({ method: 'eth_chainId', params: [] });
  });

  it('creates an ethers v6 BrowserProvider over the local-service EIP-1193 bridge', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as { method: string };
      if (body.method === 'eth_chainId') return jsonResponse({ ok: true, data: '0x61' });
      return jsonResponse({ ok: true, data: null });
    });

    const provider = createHdWalletEthersProvider({
      baseUrl: 'http://127.0.0.1:37987',
      token: 'token-123',
      fetch: fetchMock as never,
      autoConnectEvents: false,
      network: 97,
      browserProviderOptions: { staticNetwork: true }
    });

    expect(provider).toBeInstanceOf(BrowserProvider);
    await expect(provider.send('eth_chainId', [])).resolves.toBe('0x61');
    expect(fetchMock).toHaveBeenCalled();
  });



  it('creates JSON-RPC URLs, FetchRequest objects, and JsonRpcProvider instances for ethers', () => {
    const url = createHdWalletJsonRpcUrl({
      baseUrl: 'http://127.0.0.1:37987/',
      token: 'token-123'
    });
    expect(url).toBe('http://127.0.0.1:37987/rpc?token=token-123');

    const request = createHdWalletJsonRpcFetchRequest({
      baseUrl: 'http://127.0.0.1:37987/',
      token: 'token-123'
    });
    expect(request).toBeInstanceOf(FetchRequest);
    expect(request.url).toBe('http://127.0.0.1:37987/rpc');
    expect(request.getHeader('authorization')).toBe('Bearer token-123');

    const provider = createHdWalletJsonRpcProvider({
      baseUrl: 'http://127.0.0.1:37987',
      token: 'token-123',
      network: 97,
      jsonRpcProviderOptions: { staticNetwork: true }
    });
    expect(provider).toBeInstanceOf(JsonRpcProvider);
  });

  it('wires EIP-1193 provider events to the local client provider', () => {
    const on = vi.fn();
    const removeListener = vi.fn();
    const client = {
      provider: {
        request: vi.fn(),
        on,
        removeListener
      }
    } as unknown as WalletLocalClient;
    const provider = createHdWalletEip1193Provider(client);
    const listener = vi.fn();

    expect(provider.on('accountsChanged', listener)).toBe(provider);
    expect(provider.removeListener('accountsChanged', listener)).toBe(provider);
    expect(provider.off('accountsChanged', listener)).toBe(provider);

    expect(on).toHaveBeenCalledWith('accountsChanged', listener);
    expect(removeListener).toHaveBeenCalledWith('accountsChanged', listener);
    expect(removeListener).toHaveBeenCalledTimes(2);
  });
});
