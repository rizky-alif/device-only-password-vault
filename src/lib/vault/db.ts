import { openDB, type DBSchema, type IDBPDatabase } from "idb";

import type { EncryptedRecord, VaultMeta } from "./types";

interface VaultDB extends DBSchema {
  meta: { key: string; value: VaultMeta };
  records: { key: string; value: EncryptedRecord };
}

const DB_NAME = "my-password-vault";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<VaultDB>> | null = null;

export class StorageError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "StorageError";
    this.cause = cause;
  }
}

function describe(err: unknown): StorageError {
  if (err instanceof DOMException && err.name === "QuotaExceededError") {
    return new StorageError("Your device storage is full. Free up space and try again.", err);
  }
  if (err instanceof StorageError) return err;
  return new StorageError("Could not access local storage on this device.", err);
}

export function getDb() {
  if (!dbPromise) {
    if (typeof indexedDB === "undefined") {
      return Promise.reject(new StorageError("This browser does not support local storage (IndexedDB)."));
    }
    dbPromise = openDB<VaultDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "id" });
        if (!db.objectStoreNames.contains("records")) db.createObjectStore("records", { keyPath: "id" });
      },
    }).catch((e) => {
      dbPromise = null;
      throw describe(e);
    });
  }
  return dbPromise;
}

async function run<T>(fn: (db: IDBPDatabase<VaultDB>) => Promise<T>): Promise<T> {
  try {
    return await fn(await getDb());
  } catch (e) {
    throw describe(e);
  }
}

export const readMeta = () => run((db) => db.get("meta", "vault"));
export const writeMeta = (meta: VaultMeta) => run((db) => db.put("meta", meta).then(() => undefined));
export const readRecords = () => run((db) => db.getAll("records"));

export const putRecord = (rec: EncryptedRecord) =>
  run(async (db) => {
    const tx = db.transaction("records", "readwrite");
    await Promise.all([tx.store.put(rec), tx.done]);
  });

export const deleteRecord = (id: string) =>
  run(async (db) => {
    const tx = db.transaction("records", "readwrite");
    await Promise.all([tx.store.delete(id), tx.done]);
  });

/** Atomically replace the whole vault (used for setup and restore). */
export const replaceVault = (meta: VaultMeta, records: EncryptedRecord[]) =>
  run(async (db) => {
    const tx = db.transaction(["meta", "records"], "readwrite");
    const metaStore = tx.objectStore("meta");
    const recStore = tx.objectStore("records");
    await metaStore.clear();
    await recStore.clear();
    await metaStore.put(meta);
    for (const r of records) await recStore.put(r);
    await tx.done;
  });

export const wipeVault = () =>
  run(async (db) => {
    const tx = db.transaction(["meta", "records"], "readwrite");
    await Promise.all([tx.objectStore("meta").clear(), tx.objectStore("records").clear(), tx.done]);
  });

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    /* best effort */
  }
}

/** Test helper: drop the cached connection. */
export function __resetDbForTests() {
  dbPromise = null;
}
