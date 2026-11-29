import type { DppMeta, StoredDpp } from "./types";

// Generated DPPs hold many cropped images, which exceed localStorage limits, so they live in IndexedDB on this device.
const DB_NAME = "padhai-dpp";
const DATA = "dpps";
const META = "meta";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(DATA, { keyPath: "id" });
      req.result.createObjectStore(META, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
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
  const all = await result<DppMeta[]>(db.transaction(META).objectStore(META).getAll());
  db.close();
  return all.sort((a, b) => b.createdAt - a.createdAt);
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
