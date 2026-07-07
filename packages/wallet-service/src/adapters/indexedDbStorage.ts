import type { VaultStorageAdapter } from '@hd-wallet/wallet-core';

export type IndexedDbStorageAdapterOptions = {
  dbName?: string;
  storeName?: string;
  key?: string;
  backupKey?: string;
  indexedDB?: IDBFactory;
};

type VaultRecordKey = 'current' | 'backup';

export class IndexedDbStorageAdapter implements VaultStorageAdapter {
  private readonly dbName: string;
  private readonly storeName: string;
  private readonly key: VaultRecordKey;
  private readonly backupKey: VaultRecordKey;
  private readonly indexedDB: IDBFactory;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(options: IndexedDbStorageAdapterOptions = {}) {
    const idb = options.indexedDB ?? globalThis.indexedDB;
    if (!idb) throw new Error('IndexedDbStorageAdapter needs indexedDB or an injected IDBFactory');
    this.indexedDB = idb;
    this.dbName = options.dbName ?? 'hd-wallet-vault';
    this.storeName = options.storeName ?? 'vault';
    this.key = (options.key ?? 'current') as VaultRecordKey;
    this.backupKey = (options.backupKey ?? 'backup') as VaultRecordKey;
  }

  async exists(): Promise<boolean> {
    const [current, backup] = await Promise.all([this.read(), this.readBackup()]);
    return current !== null || backup !== null;
  }

  async read(): Promise<string | null> {
    return this.get(this.key);
  }

  async readBackup(): Promise<string | null> {
    return this.get(this.backupKey);
  }

  async writeAtomic(data: string): Promise<void> {
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      const currentRequest = store.get(this.key);

      currentRequest.onsuccess = () => {
        const current = typeof currentRequest.result === 'string' ? currentRequest.result : null;
        if (current !== null) store.put(current, this.backupKey);
        store.put(data, this.key);
      };
      currentRequest.onerror = () => reject(currentRequest.error ?? new Error('IndexedDB read failed'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
    });
  }

  async writeRecovered(data: string): Promise<void> {
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      store.put(data, this.key);
      store.put(data, this.backupKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB recovery write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB recovery write aborted'));
    });
  }

  async remove(): Promise<void> {
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      store.delete(this.key);
      store.delete(this.backupKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB remove failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB remove aborted'));
    });
  }

  private async get(key: VaultRecordKey): Promise<string | null> {
    const db = await this.open();
    return new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly');
      const request = tx.objectStore(this.storeName).get(key);
      request.onsuccess = () => resolve(typeof request.result === 'string' ? request.result : null);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB read failed'));
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    });
  }

  private open(): Promise<IDBDatabase> {
    this.dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = this.indexedDB.open(this.dbName, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(this.storeName)) db.createObjectStore(this.storeName);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
      request.onblocked = () => reject(new Error('IndexedDB open blocked'));
    });
    return this.dbPromise;
  }
}
