import type { DppMeta, StoredDpp } from "./types";

// Generated DPPs hold many cropped images, which exceed localStorage limits, so they live in IndexedDB on this device.
const DB_NAME = "padhai-dpp";
const DATA = "dpps";
const META = "meta";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(DATA)) req.result.createObjectStore(DATA, { keyPath: "id" });
      if (!req.result.objectStoreNames.contains(META)) req.result.createObjectStore(META, { keyPath: "id" });
    };
    req.onblocked = () => reject(new Error("Close other PadhAI tabs, then try opening My DPPs again."));
    req.onsuccess = () => { req.result.onversionchange = () => req.result.close(); resolve(req.result); };
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function result<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDpp(dpp: StoredDpp): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([DATA, META], "readwrite");
  const meta: DppMeta = { id: dpp.id, title: dpp.title, sub: dpp.sub, count: dpp.Q.length, createdAt: dpp.createdAt };
  tx.objectStore(DATA).put(dpp);
  tx.objectStore(META).put(meta);
  await done(tx);
  db.close();
}

export async function listDpps(): Promise<DppMeta[]> {
  const db = await openDb();
  try {
    // The full saved DPP is authoritative; a missing index must never hide it.
    const tx = db.transaction([DATA, META]);
    const [keys, metadata] = await Promise.all([
      result<IDBValidKey[]>(tx.objectStore(DATA).getAllKeys()),
      result<DppMeta[]>(tx.objectStore(META).getAll()),
    ]);
    const ids = new Set(keys.map(String));
    const all = metadata.filter(m => ids.has(m.id));
    const indexed = new Set(all.map(m => m.id));
    for (const key of keys) {
      if (indexed.has(String(key))) continue;
      const saved = await result<StoredDpp | undefined>(db.transaction(DATA).objectStore(DATA).get(key));
      if (!saved || !Array.isArray(saved.Q)) continue;
      const meta: DppMeta = { id: saved.id, title: saved.title, sub: saved.sub, count: saved.Q.length, createdAt: saved.createdAt };
      const repair = db.transaction(META, "readwrite");
      repair.objectStore(META).put(meta);
      await done(repair);
      all.push(meta);
    }
    return all.sort((a, b) => b.createdAt - a.createdAt);
  } finally { db.close(); }
}

export async function loadDpp(id: string): Promise<StoredDpp | null> {
  const db = await openDb();
  const found = await result<StoredDpp | undefined>(db.transaction(DATA).objectStore(DATA).get(id));
  db.close();
  return found ?? null;
}

export async function deleteDpp(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([DATA, META], "readwrite");
  tx.objectStore(DATA).delete(id);
  tx.objectStore(META).delete(id);
  await done(tx);
  db.close();
  try {
    localStorage.removeItem(`dpp_${id}`);
  } catch {
    /* progress is optional */
  }
}
