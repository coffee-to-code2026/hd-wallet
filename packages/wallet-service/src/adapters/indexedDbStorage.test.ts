import { beforeEach, describe, expect, it } from 'vitest';
import { indexedDB } from 'fake-indexeddb';
import { IndexedDbStorageAdapter } from './indexedDbStorage';

describe('IndexedDbStorageAdapter', () => {
  let dbName: string;

  beforeEach(() => {
    dbName = `hd-wallet-test-${crypto.randomUUID()}`;
  });

  it('stores current and backup values with current/bak semantics', async () => {
    const storage = new IndexedDbStorageAdapter({ dbName, indexedDB });
    expect(await storage.exists()).toBe(false);

    await storage.writeAtomic('first');
    expect(await storage.exists()).toBe(true);
    expect(await storage.read()).toBe('first');
    expect(await storage.readBackup()).toBeNull();

    await storage.writeAtomic('second');
    expect(await storage.read()).toBe('second');
    expect(await storage.readBackup()).toBe('first');
  });

  it('preserves a valid backup during recovery writes', async () => {
    const storage = new IndexedDbStorageAdapter({ dbName, indexedDB });
    await storage.writeAtomic('good');
    await storage.writeAtomic('corrupt-current');
    expect(await storage.readBackup()).toBe('good');

    await storage.writeRecovered('good');
    expect(await storage.read()).toBe('good');
    expect(await storage.readBackup()).toBe('good');
  });

  it('removes both current and backup values', async () => {
    const storage = new IndexedDbStorageAdapter({ dbName, indexedDB });
    await storage.writeAtomic('first');
    await storage.writeAtomic('second');
    await storage.remove();
    expect(await storage.exists()).toBe(false);
    expect(await storage.read()).toBeNull();
    expect(await storage.readBackup()).toBeNull();
  });
});
