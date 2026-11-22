import {
  generateDeviceKey,
  importDek,
  unlockDekWithPin,
  unlockDekWithPrf,
  withRawDek,
  wrapDekWithPin,
  wrapDekWithPrf,
} from "./crypto";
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
  biometricEnabled: false,
};

export async function getQuickStatus(): Promise<QuickUnlockStatus> {
  const rec = await db.readQuick();
  if (!rec) return EMPTY_QUICK_STATUS;
  const failed = rec.pin?.failedAttempts ?? 0;
  return {
    pinEnabled: Boolean(rec.pin),
    pinLocked: Boolean(rec.pin) && failed >= MAX_PIN_ATTEMPTS,
    pinAttemptsLeft: Math.max(0, MAX_PIN_ATTEMPTS - failed),
    biometricEnabled: Boolean(rec.biometric),
  };
}

export async function getBiometricCredential() {
  const rec = await db.readQuick();
  return rec?.biometric ? { credentialId: rec.biometric.credentialId, prfSalt: rec.biometric.prfSalt } : null;
}

async function ensureRecord(): Promise<QuickUnlockRecord> {
  const existing = await db.readQuick();
  if (existing) return existing;
  return { id: "quick", deviceKey: await generateDeviceKey(), pin: null, biometric: null };
}

async function saveOrClear(rec: QuickUnlockRecord) {
  if (!rec.pin && !rec.biometric) await db.clearQuick();
  else await db.writeQuick(rec);
}

/** Check the Master Password without unlocking (throws WrongPasswordError). */
export async function verifyMasterPassword(password: string) {
  const meta = await readVaultMeta();
  await withRawDek(password, meta.kdf, meta.wrappedDek, async () => undefined);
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
  const rec = await db.readQuick();
  if (rec) await saveOrClear({ ...rec, pin: null });
}

/**
 * Unlock with the PIN. The attempt is counted *before* checking, so closing
 * the app mid-check can't be used to get unlimited tries.
 */
export async function unlockWithPin(pin: string): Promise<UnlockedVault> {
  const rec = await db.readQuick();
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
  const rec = await db.readQuick();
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

/** Store the DEK wrapped by a WebAuthn PRF secret. Requires the Master Password. */
export async function setBiometric(
  masterPassword: string,
  cred: { credentialId: string; prfSalt: string },
  prfOutput: Uint8Array<ArrayBuffer>,
) {
  const meta = await readVaultMeta();
  await withRawDek(masterPassword, meta.kdf, meta.wrappedDek, async (raw) => {
    const rec = await ensureRecord();
    const wrappedDek = await wrapDekWithPrf(raw, prfOutput, rec.deviceKey);
    await db.writeQuick({ ...rec, biometric: { ...cred, wrappedDek, createdAt: Date.now() } });
  });
}

export async function removeBiometric() {
  const rec = await db.readQuick();
  if (rec) await saveOrClear({ ...rec, biometric: null });
}

export async function unlockWithPrf(prfOutput: Uint8Array<ArrayBuffer>): Promise<UnlockedVault> {
  const rec = await db.readQuick();
  if (!rec?.biometric) throw new QuickUnlockUnavailableError("Biometric unlock");
  const dek = await unlockDekWithPrf(prfOutput, rec.biometric.wrappedDek, rec.deviceKey);
  return openWithDek(dek);
}
