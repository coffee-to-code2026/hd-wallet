import { chmod, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { FileStorageAdapter } from './fileStorage';

const tempDirs: string[] = [];

async function createAdapter() {
  const dir = await mkdtemp(join(tmpdir(), 'hd-wallet-file-storage-'));
  tempDirs.push(dir);
  return {
    dir,
    adapter: new FileStorageAdapter({ dir, name: 'vault' })
  };
}

async function mode(path: string): Promise<number> {
  return (await stat(path)).mode & 0o777;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('FileStorageAdapter', () => {
  it('writes current and backup files with atomic replacement semantics', async () => {
    const { dir, adapter } = await createAdapter();
    await chmod(dir, 0o755);
    await adapter.writeAtomic('first');
    expect(await adapter.read()).toBe('first');
    expect(await adapter.readBackup()).toBeNull();
    expect(await mode(dir)).toBe(0o700);
    expect(await mode(join(dir, 'vault.json'))).toBe(0o600);

    await adapter.writeAtomic('second');
    expect(await adapter.read()).toBe('second');
    expect(await adapter.readBackup()).toBe('first');
    expect(await mode(join(dir, 'vault.json'))).toBe(0o600);
    expect(await mode(join(dir, 'vault.bak.json'))).toBe(0o600);
    await expect(readFile(join(dir, 'vault.tmp.json'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('writes recovered data to both current and backup and clears files on remove', async () => {
    const { dir, adapter } = await createAdapter();
    await adapter.writeRecovered('restored');

    expect(await adapter.exists()).toBe(true);
    expect(await adapter.read()).toBe('restored');
    expect(await adapter.readBackup()).toBe('restored');
    expect(await mode(join(dir, 'vault.json'))).toBe(0o600);
    expect(await mode(join(dir, 'vault.bak.json'))).toBe(0o600);

    await adapter.remove();
    expect(await adapter.exists()).toBe(false);
    expect(await adapter.read()).toBeNull();
    expect(await adapter.readBackup()).toBeNull();
  });
});
