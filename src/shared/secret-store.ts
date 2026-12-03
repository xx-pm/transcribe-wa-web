/**
 * API key storage in IndexedDB of the extension origin (chrome-extension://<id>).
 *
 * Why not chrome.storage.local: content scripts can read storage.local, and
 * restricting it via setAccessLevel is not available for the local area in
 * current Chrome. IndexedDB is bound to the extension origin, so only the
 * service worker and extension pages can open it; content scripts on
 * web.whatsapp.com use the page's origin and never see it.
 *
 * One key per provider, stored as `apiKey:<provider>`. Version 0.4 and earlier
 * kept a single key under `apiKey`; it is read as `legacy` and removed on the
 * next save.
 */
import type { ProviderId } from "./settings";

const DB_NAME = "wvt-secrets";
const STORE = "secrets";
const LEGACY_KEY = "apiKey";
const keyName = (provider: ProviderId): string => `apiKey:${provider}`;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => () => T): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const result = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(result());
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export type StoredKeys = Partial<Record<ProviderId, string>> & { legacy?: string };

export async function getApiKeys(): Promise<StoredKeys> {
  const providers: ProviderId[] = ["openai", "openrouter", "local", "custom"];
  return transaction("readonly", (store) => {
    const requests = providers.map((id) => [id, store.get(keyName(id))] as const);
    const legacy = store.get(LEGACY_KEY);
    return () => {
      const keys: StoredKeys = {};
      for (const [id, request] of requests) if (typeof request.result === "string") keys[id] = request.result;
      if (typeof legacy.result === "string") keys.legacy = legacy.result;
      return keys;
    };
  });
}

/** Replaces all keys; an empty string removes that provider's key. Drops the legacy key. */
export async function setApiKeys(keys: Record<ProviderId, string>): Promise<void> {
  await transaction("readwrite", (store) => {
    for (const [id, value] of Object.entries(keys) as [ProviderId, string][]) {
      if (value) store.put(value, keyName(id));
      else store.delete(keyName(id));
    }
    store.delete(LEGACY_KEY);
    return () => undefined;
  });
}

export async function deleteApiKey(provider: ProviderId): Promise<void> {
  await transaction("readwrite", (store) => {
    store.delete(keyName(provider));
    return () => undefined;
  });
}
