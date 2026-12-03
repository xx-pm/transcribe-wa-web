/**
 * API key storage in IndexedDB of the extension origin (chrome-extension://<id>).
 *
 * Why not chrome.storage.local: content scripts can read storage.local, and
 * restricting it via setAccessLevel is not available for the local area in
 * current Chrome. IndexedDB is bound to the extension origin, so only the
 * service worker and extension pages can open it; content scripts on
 * web.whatsapp.com use the page's origin and never see it.
 */

const DB_NAME = "wvt-secrets";
const STORE = "secrets";
const API_KEY = "apiKey";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function getApiKey(): Promise<string> {
  const value = await run("readonly", (store) => store.get(API_KEY));
  return typeof value === "string" ? value : "";
}

export async function setApiKey(apiKey: string): Promise<void> {
  await run("readwrite", (store) => store.put(apiKey, API_KEY));
}

export async function deleteApiKey(): Promise<void> {
  await run("readwrite", (store) => store.delete(API_KEY));
}
