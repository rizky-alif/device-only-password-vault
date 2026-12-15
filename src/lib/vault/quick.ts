import { generateDeviceKey, importDek, unlockDekWithPin, withRawDek, wrapDekWithPin } from "./crypto";
import * as db from "./db";
import type { QuickUnlockRecord, QuickUnlockStatus } from "./types";
import { openWithDek, readVaultMeta, type UnlockedVault } from "./vault";

export const PIN_LENGTH = 6;
export const MAX_PIN_ATTEMPTS = 5;

export const isValidPin = (pin: string) => /^\d{6}$/.test(pin);

export class InvalidPinError extends Error {
  constructor() {
    super(`PIN must be exactly ${PIN_LENGTH} digits`);
    this.name = "InvalidPinError";
  }
}

export class IncorrectPinError extends Error {
  constructor(public attemptsLeft: number) {
    super("Incorrect PIN");
    this.name = "IncorrectPinError";
  }
}

export class PinLockedError extends Error {
  constructor() {
    super("Too many incorrect PIN attempts. Unlock with your Master Password.");
    this.name = "PinLockedError";
  }
}

export class QuickUnlockUnavailableError extends Error {
  constructor(what = "Quick unlock") {
    super(`${what} is not set up on this device`);
    this.name = "QuickUnlockUnavailableError";
  }
}

export const EMPTY_QUICK_STATUS: QuickUnlockStatus = {
  pinEnabled: false,
  pinLocked: false,
  pinAttemptsLeft: MAX_PIN_ATTEMPTS,
};

/**
 * Read the quick-unlock record, cleaning up legacy biometric data.
 * Biometric unlock was removed 2026-12-15 (the user's fingerprint sensor
 * stopped working; PIN + Master Password are the unlock paths now), so a
 * `biometric` field left by an older version is dropped here — the PIN
 * wrapper and device key are kept untouched, and a record that only held
 * biometric data is cleared entirely. This never locks anyone out: the
 * Master Password always works, and an existing PIN keeps working.
 */
async function readRecord(): Promise<QuickUnlockRecord | undefined> {
  const rec = await db.readQuick();
  if (!rec) return undefined;
  if (!("biometric" in rec)) return rec;
  const { biometric: _legacy, ...clean } = rec as QuickUnlockRecord & { biometric?: unknown };
  if (clean.pin) await db.writeQuick(clean);
  else await db.clearQuick();
  return clean.pin ? clean : undefined;
}

export async function getQuickStatus(): Promise<QuickUnlockStatus> {
  const rec = await readRecord();
  if (!rec) return EMPTY_QUICK_STATUS;
  const failed = rec.pin?.failedAttempts ?? 0;
  return {
    pinEnabled: Boolean(rec.pin),
    pinLocked: Boolean(rec.pin) && failed >= MAX_PIN_ATTEMPTS,
    pinAttemptsLeft: Math.max(0, MAX_PIN_ATTEMPTS - failed),
  };
}

async function ensureRecord(): Promise<QuickUnlockRecord> {
  const existing = await readRecord();
  if (existing) return existing;
  return { id: "quick", deviceKey: await generateDeviceKey(), pin: null };
}

async function saveOrClear(rec: QuickUnlockRecord) {
  if (!rec.pin) await db.clearQuick();
  else await db.writeQuick(rec);
}

/** Set or replace the PIN. Requires the Master Password (throws WrongPasswordError). */
export async function setPin(masterPassword: string, pin: string) {
  if (!isValidPin(pin)) throw new InvalidPinError();
  const meta = await readVaultMeta();
  await withRawDek(masterPassword, meta.kdf, meta.wrappedDek, async (raw) => {
    const rec = await ensureRecord();
    const { kdf, wrappedDek } = await wrapDekWithPin(raw, pin, rec.deviceKey);
    await db.writeQuick({ ...rec, pin: { kdf, wrappedDek, failedAttempts: 0 } });
  });
}

export async function removePin() {
  const rec = await readRecord();
  if (rec) await saveOrClear({ ...rec, pin: null });
}

/**
 * Unlock with the PIN. The attempt is counted *before* checking, so closing
 * the app mid-check can't be used to get unlimited tries.
 */
export async function unlockWithPin(pin: string): Promise<UnlockedVault> {
  const rec = await readRecord();
  if (!rec?.pin) throw new QuickUnlockUnavailableError("PIN");
  if (rec.pin.failedAttempts >= MAX_PIN_ATTEMPTS) throw new PinLockedError();
  if (!isValidPin(pin)) throw new InvalidPinError();
  const failed = rec.pin.failedAttempts + 1;
  await db.writeQuick({ ...rec, pin: { ...rec.pin, failedAttempts: failed } });
  let dek: CryptoKey;
  try {
    dek = await unlockDekWithPin(pin, rec.pin.kdf, rec.pin.wrappedDek, rec.deviceKey);
  } catch (e) {
    if (e instanceof Error && e.name === "WrongPinError") {
      if (failed >= MAX_PIN_ATTEMPTS) throw new PinLockedError();
      throw new IncorrectPinError(MAX_PIN_ATTEMPTS - failed);
    }
    throw e;
  }
  await db.writeQuick({ ...rec, pin: { ...rec.pin, failedAttempts: 0 } });
  return openWithDek(dek);
}

export async function resetPinAttempts() {
  const rec = await readRecord();
  if (rec?.pin && rec.pin.failedAttempts !== 0) {
    await db.writeQuick({ ...rec, pin: { ...rec.pin, failedAttempts: 0 } });
  }
}

/**
 * Unlock with the Master Password. Also clears a PIN lockout, and when `newPin`
 * is given sets it (used by "Forgot PIN?").
 */
export async function unlockWithMasterPassword(password: string, newPin?: string): Promise<UnlockedVault> {
  if (newPin !== undefined && !isValidPin(newPin)) throw new InvalidPinError();
  const meta = await readVaultMeta();
  const dek = await withRawDek(password, meta.kdf, meta.wrappedDek, async (raw) => {
    if (newPin !== undefined) {
      const rec = await ensureRecord();
      const { kdf, wrappedDek } = await wrapDekWithPin(raw, newPin, rec.deviceKey);
      await db.writeQuick({ ...rec, pin: { kdf, wrappedDek, failedAttempts: 0 } });
    }
    return importDek(raw);
  });
  await resetPinAttempts();
  return openWithDek(dek, meta);
}
