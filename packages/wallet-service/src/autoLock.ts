export type AutoLockOptions = {
  minutes?: number;
  onLock: () => void | Promise<void>;
};

export class AutoLockController {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private minutes: number;
  private readonly onLock: () => void | Promise<void>;

  constructor(options: AutoLockOptions) {
    this.minutes = options.minutes ?? 15;
    this.onLock = options.onLock;
  }

  setMinutes(minutes: number): void {
    this.minutes = minutes;
    this.arm();
  }

  touch(): void {
    this.arm();
  }

  arm(): void {
    this.clear();
    if (this.minutes <= 0) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.onLock();
    }, this.minutes * 60_000);
  }

  clear(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
