export interface StoredPluginBundle {
  id: string;
  version: string;
  url: string;
  text: string;
  hash: string;
  downloadedAt: number;
}

const DB_NAME = 'openedu-v2-plugin-bundles';
const STORE_NAME = 'bundles';
const DB_VERSION = 1;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open plugin bundle store'));
  });
}

function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDatabase().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, mode);
        const request = run(transaction.objectStore(STORE_NAME));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Plugin bundle store request failed'));
        transaction.oncomplete = () => database.close();
        transaction.onerror = () => {
          database.close();
          reject(transaction.error ?? new Error('Plugin bundle store transaction failed'));
        };
      }),
  );
}

export async function savePluginBundle(record: StoredPluginBundle): Promise<void> {
  await withStore('readwrite', (store) => store.put(record));
}

export async function getPluginBundle(id: string): Promise<StoredPluginBundle | undefined> {
  return withStore<StoredPluginBundle | undefined>('readonly', (store) => store.get(id));
}

export async function deletePluginBundle(id: string): Promise<void> {
  await withStore('readwrite', (store) => store.delete(id));
}

export async function listPluginBundleIds(): Promise<string[]> {
  return withStore<string[]>('readonly', (store) => store.getAllKeys() as IDBRequest<string[]>);
}
