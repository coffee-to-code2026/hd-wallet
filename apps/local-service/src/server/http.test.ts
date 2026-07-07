import { describe, expect, it } from 'vitest';
import { isAllowedCorsOrigin } from './http';

describe('local-service CORS origin matching', () => {
  it('keeps exact allowed-origin matching', () => {
    expect(isAllowedCorsOrigin('http://localhost:5173', ['http://localhost:5173'])).toBe(true);
    expect(isAllowedCorsOrigin('http://localhost:5174', ['http://localhost:5173'])).toBe(false);
  });

  it('allows configured loopback port wildcards', () => {
    expect(isAllowedCorsOrigin('http://localhost:5174', ['http://localhost:*'])).toBe(true);
    expect(isAllowedCorsOrigin('http://127.0.0.1:5175', ['http://127.0.0.1:*'])).toBe(true);
    expect(isAllowedCorsOrigin('http://[::1]:5176', ['http://[::1]:*'])).toBe(true);
  });

  it('does not treat non-loopback wildcard patterns as valid CORS grants', () => {
    expect(isAllowedCorsOrigin('http://192.168.1.5:5173', ['http://192.168.1.5:*'])).toBe(false);
    expect(isAllowedCorsOrigin('http://evil.example:5173', ['http://evil.example:*'])).toBe(false);
    expect(isAllowedCorsOrigin('https://localhost:5173', ['http://localhost:*'])).toBe(false);
    expect(isAllowedCorsOrigin('http://localhost:5173', ['http://127.0.0.1:*'])).toBe(false);
  });
});
