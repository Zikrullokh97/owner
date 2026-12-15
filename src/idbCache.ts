const DB_NAME = 'edusphere_offline_v1';
const STORE_NAME = 'display_cache';

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCachedDisplayPayload<T>(monitorNumber: number): Promise<T | null> {
  const key = `display_${monitorNumber}`;
  const db = await openIdb();
  if (db) {
    try {
      const val = await new Promise<T | null>(resolve => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve((req.result as T) || null);
        req.onerror = () => resolve(null);
      });
      if (val) return val;
    } catch {
      // fallback to localStorage
    }
  }
  try {
    const raw = localStorage.getItem(`edusphere_display_cache_${monitorNumber}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function setCachedDisplayPayload<T>(monitorNumber: number, payload: T): Promise<void> {
  const key = `display_${monitorNumber}`;
  const db = await openIdb();
  if (db) {
    try {
      await new Promise<void>(resolve => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(payload, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      return;
    } catch {
      // fallback to localStorage
    }
  }
  try {
    localStorage.setItem(`edusphere_display_cache_${monitorNumber}`, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}
