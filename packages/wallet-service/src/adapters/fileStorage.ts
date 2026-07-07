import { chmod, copyFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { VaultStorageAdapter } from '@hd-wallet/wallet-core';

export type FileStorageAdapterOptions = {
  dir: string;
  name?: string;
  currentFile?: string;
  backupFile?: string;
  tempFile?: string;
};

export class FileStorageAdapter implements VaultStorageAdapter {
  private static readonly directoryMode = 0o700;
  private static readonly fileMode = 0o600;
  private readonly currentPath: string;
  private readonly backupPath: string;
  private readonly tempPath: string;

  constructor(options: FileStorageAdapterOptions) {
    if (!options?.dir) throw new Error('FileStorageAdapter needs a target dir');
    const name = options.name ?? 'hd-wallet-vault';
    this.currentPath = join(options.dir, options.currentFile ?? `${name}.json`);
    this.backupPath = join(options.dir, options.backupFile ?? `${name}.bak.json`);
    this.tempPath = join(options.dir, options.tempFile ?? `${name}.tmp.json`);
  }

  async exists(): Promise<boolean> {
    const [current, backup] = await Promise.all([this.read(), this.readBackup()]);
    return current !== null || backup !== null;
  }

  async read(): Promise<string | null> {
    return this.readFileOrNull(this.currentPath);
  }

  async readBackup(): Promise<string | null> {
    return this.readFileOrNull(this.backupPath);
  }

  async writeAtomic(data: string): Promise<void> {
    await this.ensureDir();
    await copyFile(this.currentPath, this.backupPath).then(() => this.ensureFilePrivate(this.backupPath)).catch((error: NodeJS.ErrnoException) => {
      if (error?.code === 'ENOENT') return;
      throw error;
    });
    await this.writePrivateFile(this.tempPath, data);
    await rename(this.tempPath, this.currentPath);
    await this.ensureFilePrivate(this.currentPath);
  }

  async writeRecovered(data: string): Promise<void> {
    await this.ensureDir();
    await this.writePrivateFile(this.tempPath, data);
    await rename(this.tempPath, this.currentPath);
    await this.ensureFilePrivate(this.currentPath);
    await this.writePrivateFile(this.backupPath, data);
  }

  async remove(): Promise<void> {
    await Promise.all([
      unlink(this.currentPath).catch(this.ignoreMissing),
      unlink(this.backupPath).catch(this.ignoreMissing),
      unlink(this.tempPath).catch(this.ignoreMissing)
    ]);
  }

  private async readFileOrNull(path: string): Promise<string | null> {
    try {
      return await readFile(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
      throw error;
    }
  }

  private async ensureDir(): Promise<void> {
    await mkdir(dirname(this.currentPath), { recursive: true, mode: FileStorageAdapter.directoryMode });
    await chmod(dirname(this.currentPath), FileStorageAdapter.directoryMode).catch(this.ignoreUnsupportedChmod);
  }

  private async writePrivateFile(path: string, data: string): Promise<void> {
    await writeFile(path, data, { encoding: 'utf8', mode: FileStorageAdapter.fileMode });
    await this.ensureFilePrivate(path);
  }

  private async ensureFilePrivate(path: string): Promise<void> {
    await chmod(path, FileStorageAdapter.fileMode);
  }

  private ignoreMissing(error: NodeJS.ErrnoException): void {
    if (error?.code === 'ENOENT') return;
    throw error;
  }

  private ignoreUnsupportedChmod(error: NodeJS.ErrnoException): void {
    if (['EINVAL', 'ENOSYS', 'EOPNOTSUPP', 'EPERM'].includes(error?.code ?? '')) return;
    throw error;
  }
}
