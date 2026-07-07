import type { IncomingMessage, ServerResponse } from 'node:http';
import { WalletError } from '@hd-wallet/shared';

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; retryAfterMs?: number } };

export const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';

export function stringifyJson(value: unknown): string {
  return JSON.stringify(value, (_key, current) => typeof current === 'bigint' ? current.toString() : current);
}

export async function readJsonBody<T = unknown>(request: IncomingMessage, maxBytes = 1_048_576): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) throw new WalletError('BAD_REQUEST', 'Request body is too large');
    chunks.push(buffer);
  }
  if (!chunks.length) return {} as T;
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {} as T;
  return JSON.parse(raw) as T;
}

export function sendJson<T>(response: ServerResponse, status: number, body: ApiResult<T>, headers: Record<string, string> = {}): void {
  response.writeHead(status, {
    'content-type': JSON_CONTENT_TYPE,
    'cache-control': 'no-store',
    ...headers
  });
  response.end(stringifyJson(body));
}


export function sendRawJson(response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  response.writeHead(status, {
    'content-type': JSON_CONTENT_TYPE,
    'cache-control': 'no-store',
    ...headers
  });
  response.end(status === 204 ? undefined : stringifyJson(body));
}
