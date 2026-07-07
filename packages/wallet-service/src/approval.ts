import type {
  ApprovalRequest,
  ApprovalResult,
  WalletApprovalController,
  WalletApprovalListener
} from '@hd-wallet/shared';

export type CreateLocalApprovalControllerOptions = {
  now?: () => number;
};

type QueueEntry = {
  request: ApprovalRequest;
  resolve: (result: ApprovalResult) => void;
  timer: ReturnType<typeof setTimeout> | null;
};

export class LocalApprovalController implements WalletApprovalController {
  private readonly now: () => number;
  private readonly listeners = new Set<WalletApprovalListener>();
  private readonly queue: QueueEntry[] = [];
  private current: QueueEntry | null = null;

  constructor(options: CreateLocalApprovalControllerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
  }

  getCurrentRequest(): ApprovalRequest | null {
    return this.current?.request ?? null;
  }

  subscribe(listener: WalletApprovalListener): () => void {
    this.listeners.add(listener);
    listener(this.getCurrentRequest());
    return () => {
      this.listeners.delete(listener);
    };
  }

  request(request: ApprovalRequest): Promise<ApprovalResult> {
    return new Promise<ApprovalResult>((resolve) => {
      this.queue.push({ request, resolve, timer: null });
      this.pump();
    });
  }

  approve(requestId: string): boolean {
    if (!this.current || this.current.request.id !== requestId) return false;
    this.finish({ approved: true });
    return true;
  }

  reject(requestId: string): boolean {
    if (!this.current || this.current.request.id !== requestId) return false;
    this.finish({ approved: false, reason: 'rejected' });
    return true;
  }

  private pump(): void {
    if (this.current || this.queue.length === 0) return;
    const entry = this.queue.shift()!;
    this.current = entry;
    this.emit();

    const timeoutMs = Math.max(0, entry.request.expiresAt - this.now());
    entry.timer = setTimeout(() => {
      if (this.current?.request.id !== entry.request.id) return;
      this.finish({ approved: false, reason: 'timeout' });
    }, timeoutMs);
  }

  private finish(result: ApprovalResult): void {
    if (!this.current) return;
    const entry = this.current;
    this.current = null;
    if (entry.timer) clearTimeout(entry.timer);
    entry.resolve(result);
    this.emit();
    this.pump();
  }

  private emit(): void {
    const request = this.getCurrentRequest();
    for (const listener of this.listeners) listener(request);
  }
}

export function createLocalApprovalController(options: CreateLocalApprovalControllerOptions = {}): WalletApprovalController {
  return new LocalApprovalController(options);
}
