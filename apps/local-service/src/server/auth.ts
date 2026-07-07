import type { IncomingMessage } from 'node:http';
import { timingSafeEqual } from 'node:crypto';

export const PUBLIC_PATHS = new Set(['/health', '/version']);

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname);
}

export function extractBearerToken(request: IncomingMessage): string | null {
  const value = request.headers.authorization;
  if (!value) return null;
  const match = /^Bearer\s+(.+)$/i.exec(Array.isArray(value) ? value[0] : value);
  return match?.[1]?.trim() || null;
}

export function safeTokenEqual(actual: string | null, expected: string): boolean {
  if (!actual) return false;
  const actualBuffer = Buffer.from(actual);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(actualBuffer, expectedBuffer);
}

export function isAuthorizedRequest(request: IncomingMessage, expectedToken: string): boolean {
  return safeTokenEqual(extractBearerToken(request), expectedToken);
}
