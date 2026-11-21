import { z } from "zod";

import {
  createWrappedDek,
  decryptJson,
  encryptJson,
  newKdfParams,
  prefsAad,
  recordAad,
  rewrapDek,
  unlockDek,
} from "./crypto";
import * as db from "./db";
import { randomId } from "./encoding";
import type {
  Account,
  AccountInput,
  BackupFile,
  EncryptedRecord,
  VaultMeta,
  VaultPrefs,
} from "./types";

export const DEFAULT_AUTO_LOCK_MINUTES = 5;
export const MIN_MASTER_PASSWORD_LENGTH = 10;

export type UnlockedVault = {
  meta: VaultMeta;
  dek: CryptoKey;
  accounts: Account[];
  prefs: VaultPrefs;
};

export async function setupVault(password: string): Promise<UnlockedVault> {
  if (password.length < MIN_MASTER_PASSWORD_LENGTH) {
    throw new Error(`Master Password must be at least ${MIN_MASTER_PASSWORD_LENGTH} characters`);
  }
  const kdf = newKdfParams();
  const { wrappedDek, dek } = await createWrappedDek(password, kdf);
  const prefs: VaultPrefs = { customCategories: [] };
  const now = Date.now();
  const meta: VaultMeta = {
    id: "vault",
    version: 1,
    kdf,
    wrappedDek,
    prefs: await encryptJson(dek, prefs, prefsAad()),
    autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES,
    createdAt: now,
    updatedAt: now,
  };
  await db.replaceVault(meta, []);
  return { meta, dek, accounts: [], prefs };
}

async function decryptAll(dek: CryptoKey, meta: VaultMeta, records: EncryptedRecord[]) {
  const accounts = await Promise.all(
    records.map(async (r) => {
      const acc = await decryptJson<Account>(dek, r, recordAad(r.id));
      if (acc.id !== r.id) throw new Error("Record integrity check failed");
      return acc;
    }),
  );
  const prefs = await decryptJson<VaultPrefs>(dek, meta.prefs, prefsAad());
  return { accounts, prefs };
}

export async function readVaultMeta(): Promise<VaultMeta> {
  const meta = await db.readMeta();
  if (!meta) throw new Error("No vault found on this device");
  return meta;
}

/** Decrypt all records with an already-unwrapped DEK (Master Password, PIN or biometrics). */
export async function openWithDek(dek: CryptoKey, meta?: VaultMeta): Promise<UnlockedVault> {
  const m = meta ?? (await readVaultMeta());
  const records = await db.readRecords();
  const { accounts, prefs } = await decryptAll(dek, m, records);
  return { meta: m, dek, accounts, prefs };
}

/** Throws WrongPasswordError for an incorrect Master Password. */
export async function unlockVault(password: string): Promise<UnlockedVault> {
  const meta = await readVaultMeta();
  const dek = await unlockDek(password, meta.kdf, meta.wrappedDek);
  return openWithDek(dek, meta);
}

export async function saveAccount(
  dek: CryptoKey,
  input: AccountInput,
  existing?: Account,
): Promise<Account> {
  const now = Date.now();
  const account: Account = {
    ...input,
    name: input.name.trim(),
    id: existing?.id ?? randomId(),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  const blob = await encryptJson(dek, account, recordAad(account.id));
  await db.putRecord({ id: account.id, ...blob });
  return account;
}

export const deleteAccount = (id: string) => db.deleteRecord(id);

export async function savePrefs(dek: CryptoKey, meta: VaultMeta, prefs: VaultPrefs) {
  const next: VaultMeta = {
    ...meta,
    prefs: await encryptJson(dek, prefs, prefsAad()),
    updatedAt: Date.now(),
  };
  await db.writeMeta(next);
  return next;
}

export async function saveAutoLock(meta: VaultMeta, minutes: number) {
  const next: VaultMeta = { ...meta, autoLockMinutes: minutes, updatedAt: Date.now() };
  await db.writeMeta(next);
  return next;
}

export async function changeMasterPassword(meta: VaultMeta, current: string, next: string) {
  if (next.length < MIN_MASTER_PASSWORD_LENGTH) {
    throw new Error(`Master Password must be at least ${MIN_MASTER_PASSWORD_LENGTH} characters`);
  }
  const { kdf, wrappedDek } = await rewrapDek(current, meta.kdf, meta.wrappedDek, next);
  const updated: VaultMeta = { ...meta, kdf, wrappedDek, updatedAt: Date.now() };
  await db.writeMeta(updated);
  return updated;
}

export async function exportBackup(meta: VaultMeta): Promise<BackupFile> {
  const records = await db.readRecords();
  return {
    format: "my-password-vault-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    meta,
    records,
  };
}

const b64 = z.string().min(1).regex(/^[A-Za-z0-9+/]+={0,2}$/);
const blob = z.object({ iv: b64, ct: b64 });
const backupSchema = z.object({
  format: z.literal("my-password-vault-backup"),
  version: z.literal(1),
  exportedAt: z.string(),
  meta: z.object({
    id: z.literal("vault"),
    version: z.literal(1),
    kdf: z.object({
      name: z.literal("argon2id"),
      salt: b64,
      memoryKiB: z.number().int().min(8 * 1024).max(1024 * 1024),
      iterations: z.number().int().min(1).max(20),
      parallelism: z.number().int().min(1).max(16),
      hashLength: z.literal(32),
    }),
    wrappedDek: blob,
    prefs: blob,
    autoLockMinutes: z.number().int().min(1).max(120),
    createdAt: z.number(),
    updatedAt: z.number(),
  }),
  records: z.array(blob.extend({ id: z.string().min(1).max(64) })).max(100000),
});

export class InvalidBackupError extends Error {
  constructor(message = "This file is not a valid My Password Vault backup") {
    super(message);
    this.name = "InvalidBackupError";
  }
}

export function parseBackup(text: string): BackupFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new InvalidBackupError();
  }
  const res = backupSchema.safeParse(json);
  if (!res.success) throw new InvalidBackupError();
  return res.data as BackupFile;
}

/** Decrypt every record of a backup with its Master Password; throws on wrong password or corruption. */
export async function verifyBackup(backup: BackupFile, password: string): Promise<UnlockedVault> {
  const dek = await unlockDek(password, backup.meta.kdf, backup.meta.wrappedDek);
  try {
    const { accounts, prefs } = await decryptAll(dek, backup.meta, backup.records);
    return { meta: backup.meta, dek, accounts, prefs };
  } catch {
    throw new InvalidBackupError("The backup is corrupted or has been modified");
  }
}

export const restoreBackup = (backup: BackupFile) => db.replaceVault(backup.meta, backup.records);

export const hasVault = async () => Boolean(await db.readMeta());
export const wipeVault = () => db.wipeVault();
