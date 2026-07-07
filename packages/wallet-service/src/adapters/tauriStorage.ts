import type { VaultStorageAdapter } from '@hd-wallet/wallet-core';

export type TauriFileApi = {
  createDir(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  readTextFile(path: string): Promise<string>;
  writeTextFile(path: string, data: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  copyFile?(from: string, to: string): Promise<void>;
};

export type TauriStorageAdapterOptions = {
  dir: string;
  fs: TauriFileApi;
  name?: string;
  currentFile?: string;
  backupFile?: string;
  tempFile?: string;
};

function joinPath(...parts: string[]): string {
  return parts
    .filter(Boolean)
    .map((part, index) => index === 0 ? part.replace(/\/+$/g, '') : part.replace(/^\/+|\/+$/g, ''))
    .join('/');
}

export class TauriStorageAdapter implements VaultStorageAdapter {
  private readonly fs: TauriFileApi;
  private readonly dir: string;
  private readonly currentPath: string;
  private readonly backupPath: string;
  private readonly tempPath: string;

  constructor(options: TauriStorageAdapterOptions) {
    if (!options?.dir) throw new Error('TauriStorageAdapter needs a target dir');
    if (!options?.fs) throw new Error('TauriStorageAdapter needs an injected fs API');
    const name = options.name ?? 'hd-wallet-vault';

    this.fs = options.fs;
    this.dir = options.dir;
    this.currentPath = joinPath(options.dir, options.currentFile ?? `${name}.json`);
    this.backupPath = joinPath(options.dir, options.backupFile ?? `${name}.bak.json`);
    this.tempPath = joinPath(options.dir, options.tempFile ?? `${name}.tmp.json`);
  }

  async exists(): Promise<boolean> {
    return (await this.fs.exists(this.currentPath)) || (await this.fs.exists(this.backupPath));
  }

  async read(): Promise<string | null> {
    return this.readFileOrNull(this.currentPath);
  }

  async readBackup(): Promise<string | null> {
    return this.readFileOrNull(this.backupPath);
  }

  async writeAtomic(data: string): Promise<void> {
    await this.fs.createDir(this.dir);
    if (await this.fs.exists(this.currentPath)) {
      if (this.fs.copyFile) {
        await this.fs.copyFile(this.currentPath, this.backupPath);
      } else {
        const current = await this.readFileOrNull(this.currentPath);
        if (current !== null) await this.fs.writeTextFile(this.backupPath, current);
      }
    }
    await this.fs.writeTextFile(this.tempPath, data);
    await this.fs.rename(this.tempPath, this.currentPath);
  }

  async writeRecovered(data: string): Promise<void> {
    await this.fs.createDir(this.dir);
    await this.fs.writeTextFile(this.tempPath, data);
    await this.fs.rename(this.tempPath, this.currentPath);
    await this.fs.writeTextFile(this.backupPath, data);
  }

  async remove(): Promise<void> {
    await this.removeIfExists(this.currentPath);
    await this.removeIfExists(this.backupPath);
    await this.removeIfExists(this.tempPath);
  }

  private async readFileOrNull(path: string): Promise<string | null> {
    if (!await this.fs.exists(path)) return null;
    return this.fs.readTextFile(path);
  }

  private async removeIfExists(path: string): Promise<void> {
    if (await this.fs.exists(path)) {
      await this.fs.remove(path);
    }
  }
}
