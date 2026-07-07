import { WalletError } from '@hd-wallet/shared';
import type { RouteDefinition } from '../server/http';
import type { LocalWalletRuntime } from '../wallet/service';
import { isJsonRpcRequest, jsonRpcId, toJsonRpcErrorResponse, type JsonRpcRequest, type JsonRpcResponse } from '../server/jsonRpc';

async function handleJsonRpcRequest(runtime: LocalWalletRuntime, request: unknown): Promise<JsonRpcResponse | null> {
  const id = jsonRpcId(request);
  if (!isJsonRpcRequest(request)) {
    return toJsonRpcErrorResponse(new WalletError('BAD_REQUEST', 'Invalid JSON-RPC request'), id);
  }

  // JSON-RPC notifications have no id and must not produce a response.
  if (!('id' in request)) return null;

  try {
    const result = await runtime.service.provider.request({
      method: request.method,
      params: request.params ?? []
    });
    return { jsonrpc: '2.0', id: request.id ?? null, result };
  } catch (error) {
    return toJsonRpcErrorResponse(error, request.id ?? null);
  }
}

export function createRpcRoutes(): RouteDefinition[] {
  return [
    {
      method: 'POST',
      path: '/rpc',
      handler: async ({ runtime, body }) => {
        if (Array.isArray(body)) {
          if (!body.length) {
            return {
              __rawJson: true,
              body: toJsonRpcErrorResponse(new WalletError('BAD_REQUEST', 'Invalid JSON-RPC batch'), null)
            };
          }
          const responses = (await Promise.all(body.map((request) => handleJsonRpcRequest(runtime, request))))
            .filter((response): response is JsonRpcResponse => response !== null);
          return { __rawJson: true, status: responses.length ? 200 : 204, body: responses.length ? responses : null };
        }

        const response = await handleJsonRpcRequest(runtime, body as JsonRpcRequest);
        return {
          __rawJson: true,
          status: response ? 200 : 204,
          body: response ?? null
        };
      }
    }
  ];
}
