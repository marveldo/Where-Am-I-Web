// Trails and the unfinished recording, stored on the phone (IndexedDB).
//
// Same database and stores as the original app, so trails already saved on a phone carry over.
//
// The old app opened the database once and kept that connection forever. Mobile browsers close
// idle connections, e.g. while the file picker is open for "Import GPX" (the app is in the
// background), and the next save failed with "Failed to execute 'transaction' on 'IDBDatabase':
// The database connection is closing." Here a closed connection is noticed and reopened, and an
// operation that fails because of it is tried once more.
import type { Draft, Trail } from './types';

const NAME = 'whereami';
const VERSION = 1;
type Store = 'trails' | 'draft';

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('This browser cannot save trails (no storage).'));
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('trails')) db.createObjectStore('trails', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('draft')) db.createObjectStore('draft', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => { dbp = null; };                        // closed by the browser
      db.onversionchange = () => { db.close(); dbp = null; };    // another tab is upgrading it
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Close the app in your other tabs, then try again.'));
  });
}

function connection() {
  if (!dbp) dbp = open().catch(e => { dbp = null; throw e; });
  return dbp;
}

function friendly(e: unknown): Error {
  const err = e as DOMException | null;
  if (err?.name === 'QuotaExceededError') return new Error("Your phone's storage is full. Delete some trails or photos, then try again.");
  return err instanceof Error ? err : new Error(String(err || 'Storage error'));
}

const retryable = (e: unknown) => {
  const name = (e as DOMException | null)?.name;
  return name === 'InvalidStateError' || name === 'AbortError' || name === 'UnknownError' || name === 'TransactionInactiveError';
};

async function run<T>(store: Store, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void, attempt = 0): Promise<T> {
  try {
    const db = await connection();
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);   // throws InvalidStateError on a closing connection
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve((req ? req.result : undefined) as T);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new DOMException('Transaction aborted', 'AbortError'));
    });
  } catch (e) {
    if (attempt === 0 && retryable(e)) {
      dbp = null;   // reopen and try once more
      return run(store, mode, fn, 1);
    }
    throw friendly(e);
  }
}

export const getAllTrails = () => run<Trail[]>('trails', 'readonly', s => s.getAll() as IDBRequest<Trail[]>);
export const getTrail = (id: string) => run<Trail | undefined>('trails', 'readonly', s => s.get(id) as IDBRequest<Trail | undefined>);
export const putTrail = (t: Trail) => run<IDBValidKey>('trails', 'readwrite', s => s.put(t));
export const deleteTrail = (id: string) => run<undefined>('trails', 'readwrite', s => s.delete(id));

export const saveDraft = (d: Omit<Draft, 'id'>) => run('draft', 'readwrite', s => s.put({ ...d, id: 'cur' })).catch(() => undefined);
export const getDraft = () => run<Draft | undefined>('draft', 'readonly', s => s.get('cur') as IDBRequest<Draft | undefined>).catch(() => undefined);
export const clearDraft = () => run('draft', 'readwrite', s => s.delete('cur')).catch(() => undefined);

export const newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// For tests: simulate the browser closing the connection.
export async function _closeConnectionForTest() { (await connection()).close(); }

if (typeof navigator !== 'undefined' && navigator.storage?.persist) navigator.storage.persist().catch(() => {});

// Tests can reproduce the "database connection is closing" bug from the browser console.
if (typeof window !== 'undefined') (window as unknown as { __waiCloseDb: () => Promise<void> }).__waiCloseDb = _closeConnectionForTest;
