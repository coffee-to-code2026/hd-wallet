import { BrowserProvider, FetchRequest, JsonRpcProvider, type BrowserProviderOptions, type Eip1193Provider, type JsonRpcApiProviderOptions, type Networkish } from 'ethers';
import { createWalletLocalClient, type WalletLocalClient, type WalletLocalClientOptions } from '@hd-wallet/wallet-local-client';

export type HdWalletEip1193Request = {
  method: string;
  params?: unknown[] | Record<string, unknown>;
};

export type HdWalletEip1193EventListener = (...args: unknown[]) => void;

export type HdWalletEip1193Provider = Eip1193Provider & {
  readonly client: WalletLocalClient;
  request<Result = unknown>(request: HdWalletEip1193Request): Promise<Result>;
  on(event: string, listener: HdWalletEip1193EventListener): HdWalletEip1193Provider;
  removeListener(event: string, listener: HdWalletEip1193EventListener): HdWalletEip1193Provider;
  off(event: string, listener: HdWalletEip1193EventListener): HdWalletEip1193Provider;
};

export type HdWalletEthersProviderOptions = WalletLocalClientOptions & {
  network?: Networkish;
  browserProviderOptions?: BrowserProviderOptions;
};

export type HdWalletJsonRpcProviderOptions = Pick<WalletLocalClientOptions, 'baseUrl' | 'token'> & {
  network?: Networkish;
  jsonRpcProviderOptions?: JsonRpcApiProviderOptions;
};

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

export function createHdWalletJsonRpcUrl(options: Pick<WalletLocalClientOptions, 'baseUrl' | 'token'>): string {
  const url = new URL(`${normalizeBaseUrl(options.baseUrl)}/rpc`);
  url.searchParams.set('token', options.token);
  return url.toString();
}

export function createHdWalletJsonRpcFetchRequest(options: Pick<WalletLocalClientOptions, 'baseUrl' | 'token'>): FetchRequest {
  const request = new FetchRequest(`${normalizeBaseUrl(options.baseUrl)}/rpc`);
  request.setHeader('authorization', `Bearer ${options.token}`);
  return request;
}

export function createHdWalletJsonRpcProvider(options: HdWalletJsonRpcProviderOptions): JsonRpcProvider {
  return new JsonRpcProvider(
    createHdWalletJsonRpcFetchRequest(options),
    options.network,
    options.jsonRpcProviderOptions
  );
}

function isWalletLocalClient(input: WalletLocalClientOptions | WalletLocalClient): input is WalletLocalClient {
  return typeof (input as WalletLocalClient).provider?.request === 'function';
}

function resolveClient(input: WalletLocalClientOptions | WalletLocalClient): WalletLocalClient {
  return isWalletLocalClient(input) ? input : createWalletLocalClient(input);
}

export function createHdWalletEip1193Provider(options: WalletLocalClientOptions): HdWalletEip1193Provider;
export function createHdWalletEip1193Provider(client: WalletLocalClient): HdWalletEip1193Provider;
export function createHdWalletEip1193Provider(input: WalletLocalClientOptions | WalletLocalClient): HdWalletEip1193Provider {
  const client = resolveClient(input);

  const provider: HdWalletEip1193Provider = {
    client,
    request<Result = unknown>(request: HdWalletEip1193Request): Promise<Result> {
      return client.provider.request<Result>({
        method: request.method,
        params: request.params ?? []
      });
    },
    on(event: string, listener: HdWalletEip1193EventListener): HdWalletEip1193Provider {
      client.provider.on(event as never, listener as (payload: unknown) => void);
      return provider;
    },
    removeListener(event: string, listener: HdWalletEip1193EventListener): HdWalletEip1193Provider {
      client.provider.removeListener(event as never, listener as (payload: unknown) => void);
      return provider;
    },
    off(event: string, listener: HdWalletEip1193EventListener): HdWalletEip1193Provider {
      return provider.removeListener(event, listener);
    }
  };

  return provider;
}

export function createHdWalletEthersProvider(options: HdWalletEthersProviderOptions): BrowserProvider;
export function createHdWalletEthersProvider(client: WalletLocalClient, network?: Networkish, browserProviderOptions?: BrowserProviderOptions): BrowserProvider;
export function createHdWalletEthersProvider(
  input: HdWalletEthersProviderOptions | WalletLocalClient,
  network?: Networkish,
  browserProviderOptions?: BrowserProviderOptions
): BrowserProvider {
  if (isWalletLocalClient(input)) {
    return new BrowserProvider(createHdWalletEip1193Provider(input), network, browserProviderOptions);
  }

  const { network: optionNetwork, browserProviderOptions: optionBrowserProviderOptions, ...clientOptions } = input;
  return new BrowserProvider(
    createHdWalletEip1193Provider(clientOptions),
    network ?? optionNetwork,
    browserProviderOptions ?? optionBrowserProviderOptions
  );
}

export type { WalletLocalClient, WalletLocalClientOptions } from '@hd-wallet/wallet-local-client';
