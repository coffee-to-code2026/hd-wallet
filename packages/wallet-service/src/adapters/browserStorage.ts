import type { VaultStorageAdapter } from '@hd-wallet/wallet-core';

export type BrowserStorageAdapterOptions = {
  key?: string;
  backupKey?: string;
  storage?: Storage;
};

export class BrowserStorageAdapter implements VaultStorageAdapter {
  private readonly key: string;
  private readonly backupKey: string;
  private readonly storage: Storage;

  constructor(options: BrowserStorageAdapterOptions = {}) {
    if (typeof window === 'undefined' && !options.storage) {
      throw new Error('BrowserStorageAdapter needs window.localStorage or an injected Storage object');
    }
    this.key = options.key ?? 'hd-wallet:vault';
    this.backupKey = options.backupKey ?? `${this.key}:bak`;
    this.storage = options.storage ?? window.localStorage;
  }

  async exists(): Promise<boolean> {
    return this.storage.getItem(this.key) !== null || this.storage.getItem(this.backupKey) !== null;
  }

  async read(): Promise<string | null> {
    return this.storage.getItem(this.key);
  }

  async readBackup(): Promise<string | null> {
    return this.storage.getItem(this.backupKey);
  }

  async writeAtomic(data: string): Promise<void> {
    const current = this.storage.getItem(this.key);
    if (current !== null) this.storage.setItem(this.backupKey, current);
    this.storage.setItem(this.key, data);
  }

  async writeRecovered(data: string): Promise<void> {
    this.storage.setItem(this.key, data);
    this.storage.setItem(this.backupKey, data);
  }

  async remove(): Promise<void> {
    this.storage.removeItem(this.key);
    this.storage.removeItem(this.backupKey);
  }
}
