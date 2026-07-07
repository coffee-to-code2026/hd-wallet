export type VaultStorageAdapter = {
  exists(): Promise<boolean>;
  read(): Promise<string | null>;
  writeAtomic(data: string): Promise<void>;
  readBackup?(): Promise<string | null>;
  writeRecovered?(data: string): Promise<void>;
  remove(): Promise<void>;
};

export class MemoryStorageAdapter implements VaultStorageAdapter {
  private current: string | null;
  private backup: string | null;

  constructor(initial?: string | null) {
    this.current = initial ?? null;
    this.backup = null;
  }

  async exists(): Promise<boolean> {
    return this.current !== null || this.backup !== null;
  }

  async read(): Promise<string | null> {
    return this.current;
  }

  async readBackup(): Promise<string | null> {
    return this.backup;
  }

  async writeAtomic(data: string): Promise<void> {
    if (this.current !== null) this.backup = this.current;
    this.current = data;
  }

  async writeRecovered(data: string): Promise<void> {
    this.current = data;
    this.backup = data;
  }

  async remove(): Promise<void> {
    this.current = null;
    this.backup = null;
  }

  snapshot(): { current: string | null; backup: string | null } {
    return { current: this.current, backup: this.backup };
  }

  overwriteCurrent(data: string | null): void {
    this.current = data;
  }

  overwriteBackup(data: string | null): void {
    this.backup = data;
  }
}
