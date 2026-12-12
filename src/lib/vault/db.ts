import { openDB, type DBSchema, type IDBPDatabase } from "idb";

import type { BackupState, EncryptedRecord, PersistentStorageStatus, QuickUnlockRecord, VaultMeta } from "./types";

interface VaultDB extends DBSchema {
  /** Vault meta plus the non-secret backup-state record. */
  meta: { key: string; value: VaultMeta | BackupState };
  records: { key: string; value: EncryptedRecord };
  /** Device-only quick unlock (PIN / biometrics). Never exported. */
  quick: { key: string; value: QuickUnlockRecord };
}

const DB_NAME = "my-password-vault";
const DB_VERSION = 2;
const ALL_STORES = ["meta", "records", "quick"] as const;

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
        if (!db.objectStoreNames.contains("quick")) db.createObjectStore("quick", { keyPath: "id" });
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

export const readMeta = () =>
  run(async (db) => (await db.get("meta", "vault")) as VaultMeta | undefined);
export const readBackupState = () =>
  run(async (db) => (await db.get("meta", "backup-state")) as BackupState | undefined);
export const writeBackupState = (state: BackupState) =>
  run((db) => db.put("meta", state).then(() => undefined));
export const writeMeta = (meta: VaultMeta) => run((db) => db.put("meta", meta).then(() => undefined));
export const readRecords = () => run((db) => db.getAll("records"));

export const readQuick = () => run((db) => db.get("quick", "quick"));
export const writeQuick = (rec: QuickUnlockRecord) => run((db) => db.put("quick", rec).then(() => undefined));
export const clearQuick = () => run((db) => db.clear("quick"));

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

/**
 * Atomically replace the whole vault (used for setup and restore). Quick unlock
 * is cleared because it wraps the previous vault's key.
 */
export const replaceVault = (meta: VaultMeta, records: EncryptedRecord[]) =>
  run(async (db) => {
    const tx = db.transaction(ALL_STORES, "readwrite");
    const metaStore = tx.objectStore("meta");
    const recStore = tx.objectStore("records");
    await metaStore.clear();
    await recStore.clear();
    await tx.objectStore("quick").clear();
    await metaStore.put(meta);
    for (const r of records) await recStore.put(r);
    await tx.done;
  });

export const wipeVault = () =>
  run(async (db) => {
    const tx = db.transaction(ALL_STORES, "readwrite");
    await Promise.all([
      tx.objectStore("meta").clear(),
      tx.objectStore("records").clear(),
      tx.objectStore("quick").clear(),
      tx.done,
    ]);
  });

/**
 * Persistent-storage status. "persisted" only protects against automatic
 * eviction under storage pressure — it does NOT protect against the user
 * manually clearing Chrome "Cookie dan data situs" (site data).
 */
export async function getPersistentStorageStatus(): Promise<PersistentStorageStatus> {
  try {
    if (!navigator.storage?.persisted) return "unsupported";
    return (await navigator.storage.persisted()) ? "persisted" : "not-persisted";
  } catch {
    return "unsupported";
  }
}

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistentStorage(): Promise<PersistentStorageStatus> {
  try {
    if (!navigator.storage?.persist || !navigator.storage?.persisted) return "unsupported";
    if (!(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
    return getPersistentStorageStatus();
  } catch {
    return getPersistentStorageStatus();
  }
}

/** Test helper: drop the cached connection. */
export function __resetDbForTests() {
  dbPromise = null;
}
