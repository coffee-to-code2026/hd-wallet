import { describe, expect, it } from 'vitest';
import { TauriStorageAdapter, type TauriFileApi } from './tauriStorage';

function createFakeFs() {
  const files = new Map<string, string>();
  const fs: TauriFileApi = {
    async createDir() {},
    async exists(path) {
      return files.has(path);
    },
    async readTextFile(path) {
      const value = files.get(path);
      if (value === undefined) throw new Error(`ENOENT:${path}`);
      return value;
    },
    async writeTextFile(path, data) {
      files.set(path, data);
    },
    async rename(from, to) {
      const value = files.get(from);
      if (value === undefined) throw new Error(`ENOENT:${from}`);
      files.delete(from);
      files.set(to, value);
    },
    async remove(path) {
      files.delete(path);
    },
    async copyFile(from, to) {
      const value = files.get(from);
      if (value === undefined) throw new Error(`ENOENT:${from}`);
      files.set(to, value);
    }
  };

  return { fs, files };
}

describe('TauriStorageAdapter', () => {
  it('writes current/backup content through injected Tauri-like fs API', async () => {
    const { fs, files } = createFakeFs();
    const adapter = new TauriStorageAdapter({
      dir: '/vault',
      name: 'wallet',
      fs
    });

    await adapter.writeAtomic('first');
    expect(await adapter.read()).toBe('first');
    expect(await adapter.readBackup()).toBeNull();

    await adapter.writeAtomic('second');
    expect(await adapter.read()).toBe('second');
    expect(await adapter.readBackup()).toBe('first');
    expect(files.has('/vault/wallet.tmp.json')).toBe(false);
  });

  it('writes recovered data and removes all slots', async () => {
    const { fs } = createFakeFs();
    const adapter = new TauriStorageAdapter({
      dir: '/vault',
      name: 'wallet',
      fs
    });

    await adapter.writeRecovered('restored');
    expect(await adapter.read()).toBe('restored');
    expect(await adapter.readBackup()).toBe('restored');

    await adapter.remove();
    expect(await adapter.exists()).toBe(false);
  });
});
