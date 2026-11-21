import { argon2id } from "hash-wasm";

import { base64ToBytes, bytesToBase64, randomBytes } from "./encoding";
import type { EncryptedBlob, KdfParams } from "./types";

/**
 * Argon2id parameters. 64 MiB / 3 passes is above the OWASP minimum and
 * stays around 1–3 s on a mid-range phone. Parameters are stored with the
 * vault so they can be raised later without breaking existing vaults.
 */
export const DEFAULT_KDF = {
  memoryKiB: 64 * 1024,
  iterations: 3,
  parallelism: 1,
} as const;

const DEK_AAD = new TextEncoder().encode("mpv:dek:v1");
const PREFS_AAD = new TextEncoder().encode("mpv:prefs:v1");
export const recordAad = (id: string) => new TextEncoder().encode(`mpv:record:v1:${id}`);
export const prefsAad = () => PREFS_AAD;

export class WrongPasswordError extends Error {
  constructor() {
    super("Incorrect Master Password");
    this.name = "WrongPasswordError";
  }
}

export function newKdfParams(): KdfParams {
  return {
    name: "argon2id",
    salt: bytesToBase64(randomBytes(16)),
    memoryKiB: DEFAULT_KDF.memoryKiB,
    iterations: DEFAULT_KDF.iterations,
    parallelism: DEFAULT_KDF.parallelism,
    hashLength: 32,
  };
}

/** Derive the Key Encryption Key from the Master Password with Argon2id. */
export async function deriveKek(password: string, kdf: KdfParams): Promise<CryptoKey> {
  if (kdf.name !== "argon2id") throw new Error("Unsupported key derivation function");
  const derived = await argon2id({
    password: password.normalize("NFKC"),
    salt: base64ToBytes(kdf.salt),
    memorySize: kdf.memoryKiB,
    iterations: kdf.iterations,
    parallelism: kdf.parallelism,
    hashLength: kdf.hashLength,
    outputType: "binary",
  });
  const raw = new Uint8Array(derived);
  derived.fill(0);
  try {
    return await crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, [
      "encrypt",
      "decrypt",
    ]);
  } finally {
    raw.fill(0);
  }
}

export async function importDek(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptBytes(
  key: CryptoKey,
  data: Uint8Array<ArrayBuffer>,
  aad: Uint8Array<ArrayBuffer>,
): Promise<EncryptedBlob> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, key, data);
  return { iv: bytesToBase64(iv), ct: bytesToBase64(new Uint8Array(ct)) };
}

export async function decryptBytes(
  key: CryptoKey,
  blob: EncryptedBlob,
  aad: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(blob.iv), additionalData: aad },
    key,
    base64ToBytes(blob.ct),
  );
  return new Uint8Array(pt);
}

export async function encryptJson(key: CryptoKey, value: unknown, aad: Uint8Array<ArrayBuffer>) {
  return encryptBytes(key, new TextEncoder().encode(JSON.stringify(value)), aad);
}

export async function decryptJson<T>(
  key: CryptoKey,
  blob: EncryptedBlob,
  aad: Uint8Array<ArrayBuffer>,
): Promise<T> {
  const bytes = await decryptBytes(key, blob, aad);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

/** Create a fresh random 256-bit DEK and wrap it with the password-derived KEK. */
export async function createWrappedDek(password: string, kdf: KdfParams) {
  const kek = await deriveKek(password, kdf);
  const raw = randomBytes(32);
  try {
    const wrappedDek = await encryptBytes(kek, raw, DEK_AAD);
    const dek = await importDek(raw);
    return { wrappedDek, dek };
  } finally {
    raw.fill(0);
  }
}

/** Unwrap raw DEK bytes. Callers must zero the returned buffer. */
export async function unwrapRawDek(password: string, kdf: KdfParams, wrapped: EncryptedBlob) {
  const kek = await deriveKek(password, kdf);
  try {
    return await decryptBytes(kek, wrapped, DEK_AAD);
  } catch {
    throw new WrongPasswordError();
  }
}

export async function unlockDek(password: string, kdf: KdfParams, wrapped: EncryptedBlob) {
  const raw = await unwrapRawDek(password, kdf, wrapped);
  try {
    return await importDek(raw);
  } finally {
    raw.fill(0);
  }
}

/** Re-wrap the same DEK under a new Master Password (records stay as they are). */
export async function rewrapDek(
  currentPassword: string,
  kdf: KdfParams,
  wrapped: EncryptedBlob,
  newPassword: string,
) {
  const raw = await unwrapRawDek(currentPassword, kdf, wrapped);
  try {
    const newKdf = newKdfParams();
    const kek = await deriveKek(newPassword, newKdf);
    const wrappedDek = await encryptBytes(kek, raw, DEK_AAD);
    return { kdf: newKdf, wrappedDek };
  } finally {
    raw.fill(0);
  }
}

/** Run `fn` with the raw DEK bytes unwrapped by the Master Password, then zero them. */
export async function withRawDek<T>(
  password: string,
  kdf: KdfParams,
  wrapped: EncryptedBlob,
  fn: (raw: Uint8Array<ArrayBuffer>) => Promise<T>,
): Promise<T> {
  const raw = await unwrapRawDek(password, kdf, wrapped);
  try {
    return await fn(raw);
  } finally {
    raw.fill(0);
  }
}

/* ------------------------------------------------------------------ */
/* Quick unlock (PIN / biometrics) — device-only extra wrappers of DEK */
/* ------------------------------------------------------------------ */

const PIN_AAD = new TextEncoder().encode("mpv:pin:v1");
const BIO_AAD = new TextEncoder().encode("mpv:bio:v1");
const DEVICE_AAD = new TextEncoder().encode("mpv:device:v1");

export class WrongPinError extends Error {
  constructor() {
    super("Incorrect PIN");
    this.name = "WrongPinError";
  }
}

/** The stored quick-unlock data can no longer be opened (e.g. device key lost). */
export class QuickUnlockBrokenError extends Error {
  constructor(message = "Quick unlock is no longer valid on this device. Use your Master Password.") {
    super(message);
    this.name = "QuickUnlockBrokenError";
  }
}

/**
 * A random AES key that never leaves this browser (non-extractable). Quick-unlock
 * wrappers are additionally sealed with it, so copied storage files alone are not
 * enough to brute-force a 6-digit PIN.
 */
export async function generateDeviceKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function seal(deviceKey: CryptoKey, inner: EncryptedBlob) {
  return encryptJson(deviceKey, inner, DEVICE_AAD);
}

async function unseal(deviceKey: CryptoKey, outer: EncryptedBlob) {
  try {
    return await decryptJson<EncryptedBlob>(deviceKey, outer, DEVICE_AAD);
  } catch {
    throw new QuickUnlockBrokenError();
  }
}

async function importRawAsDek(raw: Uint8Array<ArrayBuffer>) {
  try {
    return await importDek(raw);
  } finally {
    raw.fill(0);
  }
}

/** Wrap the DEK with an Argon2id key derived from the PIN, then seal with the device key. */
export async function wrapDekWithPin(raw: Uint8Array<ArrayBuffer>, pin: string, deviceKey: CryptoKey) {
  const kdf = newKdfParams();
  const kek = await deriveKek(pin, kdf);
  const inner = await encryptBytes(kek, raw, PIN_AAD);
  return { kdf, wrappedDek: await seal(deviceKey, inner) };
}

export async function unlockDekWithPin(
  pin: string,
  kdf: KdfParams,
  wrapped: EncryptedBlob,
  deviceKey: CryptoKey,
) {
  const inner = await unseal(deviceKey, wrapped);
  const kek = await deriveKek(pin, kdf);
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = await decryptBytes(kek, inner, PIN_AAD);
  } catch {
    throw new WrongPinError();
  }
  return importRawAsDek(raw);
}

/** Turn a WebAuthn PRF output (secret from the device's authenticator) into an AES key. */
async function prfKek(prf: Uint8Array<ArrayBuffer>) {
  if (prf.byteLength < 32) throw new QuickUnlockBrokenError("Biometric key is too short");
  const base = await crypto.subtle.importKey("raw", prf, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: BIO_AAD },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function wrapDekWithPrf(
  raw: Uint8Array<ArrayBuffer>,
  prf: Uint8Array<ArrayBuffer>,
  deviceKey: CryptoKey,
) {
  const kek = await prfKek(prf);
  const inner = await encryptBytes(kek, raw, BIO_AAD);
  return seal(deviceKey, inner);
}

export async function unlockDekWithPrf(
  prf: Uint8Array<ArrayBuffer>,
  wrapped: EncryptedBlob,
  deviceKey: CryptoKey,
) {
  const inner = await unseal(deviceKey, wrapped);
  const kek = await prfKek(prf);
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = await decryptBytes(kek, inner, BIO_AAD);
  } catch {
    throw new QuickUnlockBrokenError("Biometric unlock failed. Use your PIN or Master Password.");
  }
  return importRawAsDek(raw);
}
