import { WalletError } from '@hd-wallet/shared';

export type LoginGuardOptions = {
  now?: () => number;
  freeAttempts?: number;
  baseLockMs?: number;
  maxLockMs?: number;
};

export class LoginGuard {
  private readonly now: () => number;
  private readonly freeAttempts: number;
  private readonly baseLockMs: number;
  private readonly maxLockMs: number;
  private failures = 0;
  private lockedUntil = 0;

  constructor(options: LoginGuardOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.freeAttempts = options.freeAttempts ?? 5;
    this.baseLockMs = options.baseLockMs ?? 30_000;
    this.maxLockMs = options.maxLockMs ?? 15 * 60_000;
  }

  lockedForMs(): number {
    return Math.max(0, this.lockedUntil - this.now());
  }

  assertNotLocked(): void {
    const retryAfterMs = this.lockedForMs();
    if (retryAfterMs > 0) {
      throw new WalletError('LOCKED_OUT', `Too many attempts. Try again in ${Math.ceil(retryAfterMs / 1000)} seconds.`, { retryAfterMs });
    }
  }

  recordFailure(): void {
    this.failures += 1;
    if (this.failures <= this.freeAttempts) return;
    const exponent = this.failures - this.freeAttempts - 1;
    const lockMs = Math.min(this.baseLockMs * 2 ** exponent, this.maxLockMs);
    this.lockedUntil = this.now() + lockMs;
  }

  recordSuccess(): void {
    this.failures = 0;
    this.lockedUntil = 0;
  }

  snapshot(): { failures: number; lockedUntil: number; lockedForMs: number } {
    return {
      failures: this.failures,
      lockedUntil: this.lockedUntil,
      lockedForMs: this.lockedForMs()
    };
  }
}
