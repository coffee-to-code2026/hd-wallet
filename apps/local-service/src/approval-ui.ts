import { spawn } from 'node:child_process';
import type { ApprovalRequest, WalletApprovalController } from '@hd-wallet/shared';
import type { LocalServiceConfig } from './config';

export type OpenApprovalUi = (url: string) => void | Promise<void>;

export type ApprovalUiAutoOpenOptions = {
  config: Pick<LocalServiceConfig, 'approvalUiUrl' | 'autoOpenApprovalUi'>;
  approval: Pick<WalletApprovalController, 'subscribe'>;
  openUrl?: OpenApprovalUi;
  log?: Pick<Console, 'warn'>;
};

export function openUrlInDefaultBrowser(url: string): void {
  const platform = process.platform;
  const command = platform === 'darwin' ? 'open' : platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = platform === 'win32' ? ['/c', 'start', '', url] : [url];
  const child = spawn(command, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });
  child.once('error', () => undefined);
  child.unref();
}

export function attachApprovalUiAutoOpen(options: ApprovalUiAutoOpenOptions): () => void {
  const url = options.config.approvalUiUrl;
  if (!options.config.autoOpenApprovalUi || !url) return () => undefined;

  const openUrl = options.openUrl ?? openUrlInDefaultBrowser;
  const log = options.log ?? console;
  let lastOpenedRequestId: string | null = null;

  return options.approval.subscribe((request: ApprovalRequest | null) => {
    if (!request || request.id === lastOpenedRequestId) return;
    lastOpenedRequestId = request.id;
    Promise.resolve().then(() => openUrl(url)).catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      log.warn(`Unable to open HD Wallet approval UI: ${message}`);
    });
  });
}
