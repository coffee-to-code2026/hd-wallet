import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { URL } from 'node:url';
import { WalletError } from '@hd-wallet/shared';
import { isLoopbackHost, type LocalServiceConfig } from '../config';
import type { LocalWalletRuntime } from '../wallet/service';
import { isAuthorizedRequest, isPublicPath, safeTokenEqual } from './auth';
import { readJsonBody, sendJson, sendRawJson, stringifyJson } from './json';
import { toWalletHttpError } from './errors';
import { toJsonRpcErrorResponse } from './jsonRpc';


type RawSocket = import('node:stream').Duplex;

function websocketAcceptKey(key: string): string {
  return createHash('sha1')
    .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest('base64');
}

function websocketFrame(data: unknown): Buffer {
  const payload = Buffer.from(stringifyJson(data), 'utf8');
  if (payload.length < 126) return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
  if (payload.length <= 0xffff) {
    const header = Buffer.allocUnsafe(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
    return Buffer.concat([header, payload]);
  }
  const header = Buffer.allocUnsafe(10);
  header[0] = 0x81;
  header[1] = 127;
  header.writeBigUInt64BE(BigInt(payload.length), 2);
  return Buffer.concat([header, payload]);
}

function websocketCloseFrame(): Buffer {
  return Buffer.from([0x88, 0x00]);
}

function tokenFromUpgradeRequest(request: IncomingMessage, url: URL): string | null {
  const queryToken = url.searchParams.get('token');
  if (queryToken) return queryToken;
  const protocol = request.headers['sec-websocket-protocol'];
  const protocols = typeof protocol === 'string'
    ? protocol.split(',').map((value) => value.trim()).filter(Boolean)
    : [];
  const bearerProtocol = protocols.find((value) => value.startsWith('bearer.'));
  return bearerProtocol ? bearerProtocol.slice('bearer.'.length) : null;
}

function attachEventsWebSocket(options: StartHttpServerOptions, request: IncomingMessage, socket: RawSocket): void {
  const host = request.headers.host ?? `${options.config.host}:${options.config.port}`;
  const url = new URL(request.url ?? '/', `http://${host}`);
  if (url.pathname !== '/events' || !safeTokenEqual(tokenFromUpgradeRequest(request, url), options.config.token)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const key = request.headers['sec-websocket-key'];
  if (typeof key !== 'string') {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  socket.write([
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${websocketAcceptKey(key)}`,
    '\r\n'
  ].join('\r\n'));

  const send = (event: unknown) => {
    if (!socket.destroyed) socket.write(websocketFrame(event));
  };
  const unsubscribeWallet = options.runtime.service.events.subscribe((event) => {
    send({ type: 'wallet-event', event });
  });
  const unsubscribeApproval = options.runtime.approval.subscribe((approvalRequest) => {
    send({ type: 'approval-request', request: approvalRequest });
  });
  const heartbeat = setInterval(() => send({ type: 'service-status', status: 'ready' }), 25_000);
  const cleanup = () => {
    clearInterval(heartbeat);
    unsubscribeWallet();
    unsubscribeApproval();
  };
  socket.on('data', (chunk: Buffer) => {
    // Close frame opcode 0x8. We do not need client messages for this one-way event stream.
    if ((chunk[0] & 0x0f) === 0x08) {
      socket.write(websocketCloseFrame());
      socket.end();
    }
  });
  socket.once('close', cleanup);
  socket.once('error', cleanup);
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type RouteContext<Body = unknown> = {
  request: IncomingMessage;
  response: ServerResponse;
  url: URL;
  body: Body;
  params: Record<string, string>;
  config: LocalServiceConfig;
  runtime: LocalWalletRuntime;
};

export type RawJsonRouteResult = { __rawJson: true; status?: number; body: unknown; headers?: Record<string, string> };

export type RouteResult<T = unknown> = T | { __stream: true } | RawJsonRouteResult;

export type RouteDefinition = {
  method: HttpMethod;
  path: string | RegExp;
  handler(context: RouteContext): Promise<RouteResult> | RouteResult;
};

export type StartHttpServerOptions = {
  config: LocalServiceConfig;
  runtime: LocalWalletRuntime;
  routes: RouteDefinition[];
};

function parseLoopbackPortWildcardOrigin(allowedOrigin: string): { protocol: string; hostname: string } | null {
  const match = /^(https?):\/\/(\[[^\]]+\]|[^/:]+):\*$/.exec(allowedOrigin.trim());
  if (!match) return null;
  const hostname = match[2].toLowerCase();
  if (!isLoopbackHost(hostname)) return null;
  return {
    protocol: `${match[1]}:`,
    hostname
  };
}

function parseCorsOrigin(origin: string): URL | null {
  try {
    const url = new URL(origin);
    return url.origin === origin ? url : null;
  } catch {
    return null;
  }
}

export function isAllowedCorsOrigin(origin: string | undefined, allowedOrigins: readonly string[]): boolean {
  if (!origin) return false;
  for (const allowedOrigin of allowedOrigins) {
    if (allowedOrigin === origin) return true;

    const wildcard = parseLoopbackPortWildcardOrigin(allowedOrigin);
    if (!wildcard) continue;

    const url = parseCorsOrigin(origin);
    if (!url || !url.port) continue;
    if (url.protocol !== wildcard.protocol) continue;
    if (url.hostname.toLowerCase() !== wildcard.hostname) continue;
    if (!isLoopbackHost(url.hostname)) continue;
    return true;
  }
  return false;
}

function corsHeaders(config: LocalServiceConfig, origin: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {
    'vary': 'origin',
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': 'authorization,content-type',
    'access-control-max-age': '600'
  };
  if (origin && isAllowedCorsOrigin(origin, config.allowedOrigins)) {
    headers['access-control-allow-origin'] = origin;
  }
  return headers;
}

function matchRoute(route: RouteDefinition, method: string, pathname: string): Record<string, string> | null {
  if (route.method !== method) return null;
  if (typeof route.path === 'string') return route.path === pathname ? {} : null;
  const match = route.path.exec(pathname);
  if (!match) return null;
  return match.groups ?? {};
}

function findRoute(routes: RouteDefinition[], method: string, pathname: string): { route: RouteDefinition; params: Record<string, string> } | null {
  for (const route of routes) {
    const params = matchRoute(route, method, pathname);
    if (params) return { route, params };
  }
  return null;
}


function isRawJsonRouteResult(result: unknown): result is RawJsonRouteResult {
  return !!result && typeof result === 'object' && '__rawJson' in result;
}

function unauthorized(response: ServerResponse, headers: Record<string, string>): void {
  sendJson(response, 401, { ok: false, error: { code: 'BAD_REQUEST', message: 'Missing or invalid local-service bearer token' } }, headers);
}

function isRpcQueryAuthorized(url: URL, token: string): boolean {
  return url.pathname === '/rpc' && safeTokenEqual(url.searchParams.get('token'), token);
}

export function createHttpServer(options: StartHttpServerOptions): Server {
  const server = createServer(async (request, response) => {
    const method = request.method ?? 'GET';
    const host = request.headers.host ?? `${options.config.host}:${options.config.port}`;
    const url = new URL(request.url ?? '/', `http://${host}`);
    const origin = Array.isArray(request.headers.origin) ? request.headers.origin[0] : request.headers.origin;
    const headers = corsHeaders(options.config, origin);

    if (method === 'OPTIONS') {
      response.writeHead(204, headers);
      response.end();
      return;
    }

    if (!isPublicPath(url.pathname) && !isAuthorizedRequest(request, options.config.token) && !isRpcQueryAuthorized(url, options.config.token)) {
      unauthorized(response, headers);
      return;
    }

    const match = findRoute(options.routes, method, url.pathname);
    if (!match) {
      sendJson(response, 404, { ok: false, error: { code: 'BAD_REQUEST', message: `No route for ${method} ${url.pathname}` } }, headers);
      return;
    }

    try {
      const body = ['POST', 'PATCH', 'DELETE'].includes(method) ? await readJsonBody(request) : {};
      const result = await match.route.handler({
        request,
        response,
        url,
        body,
        params: match.params,
        config: options.config,
        runtime: options.runtime
      });
      if (result && typeof result === 'object' && '__stream' in result) return;
      if (isRawJsonRouteResult(result)) {
        sendRawJson(response, result.status ?? 200, result.body, { ...headers, ...(result.headers ?? {}) });
        return;
      }
      sendJson(response, 200, { ok: true, data: result }, headers);
    } catch (error) {
      if (url.pathname === '/rpc') {
        sendRawJson(response, 200, toJsonRpcErrorResponse(error), headers);
        return;
      }
      const mapped = toWalletHttpError(error);
      sendJson(response, mapped.status, mapped.body, headers);
    }
  });
  server.on('upgrade', (request, socket) => attachEventsWebSocket(options, request, socket));
  return server;
}

export async function startHttpServer(options: StartHttpServerOptions): Promise<Server> {
  const server = createHttpServer(options);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.config.port, options.config.host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  return server;
}

export function requireStringField(body: unknown, field: string): string {
  if (!body || typeof body !== 'object') throw new WalletError('BAD_REQUEST', 'Expected JSON object body');
  const value = (body as Record<string, unknown>)[field];
  if (typeof value !== 'string' || !value.trim()) throw new WalletError('BAD_REQUEST', `${field} is required`);
  return value;
}

export function requireObjectBody<T extends Record<string, unknown> = Record<string, unknown>>(body: unknown): T {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new WalletError('BAD_REQUEST', 'Expected JSON object body');
  return body as T;
}

export function writeSse(response: ServerResponse, event: string, data: unknown): void {
  response.write(`event: ${event}\n`);
  response.write(`data: ${stringifyJson(data)}\n\n`);
}
