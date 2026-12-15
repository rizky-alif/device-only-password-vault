// @vitest-environment node
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { WrongPasswordError } from "@/lib/vault/crypto";
import { __resetDbForTests, readQuick, wipeVault, writeQuick } from "@/lib/vault/db";
import {
  getQuickStatus,
  IncorrectPinError,
  InvalidPinError,
  MAX_PIN_ATTEMPTS,
  PinLockedError,
  setPin,
  unlockWithMasterPassword,
  unlockWithPin,
} from "@/lib/vault/quick";
import { exportBackup, restoreBackup, saveAccount, setupVault } from "@/lib/vault/vault";

const MASTER = "correct horse battery staple 42!";
const PIN = "482916";

beforeEach(async () => {
  __resetDbForTests();
  await wipeVault();
});

async function vaultWithAccount() {
  const v = await setupVault(MASTER);
  await saveAccount(v.dek, {
    name: "Bank", username: "rizky", email: "", password: "Bank-Pw-123!", url: "", category: "Banking", notes: "", favorite: false,
  });
  return v;
}

describe("PIN quick unlock", () => {
  it("only accepts exactly 6 digits", async () => {
    await vaultWithAccount();
    await expect(setPin(MASTER, "12345")).rejects.toBeInstanceOf(InvalidPinError);
    await expect(setPin(MASTER, "1234567")).rejects.toBeInstanceOf(InvalidPinError);
    await expect(setPin(MASTER, "12a456")).rejects.toBeInstanceOf(InvalidPinError);
  });

  it("requires the Master Password to set a PIN", async () => {
    await vaultWithAccount();
    await expect(setPin("wrong master password", PIN)).rejects.toBeInstanceOf(WrongPasswordError);
    expect((await getQuickStatus()).pinEnabled).toBe(false);
  });

  it("unlocks and decrypts accounts with the correct PIN", async () => {
    await vaultWithAccount();
    await setPin(MASTER, PIN);
    const v = await unlockWithPin(PIN);
    expect(v.accounts[0]?.password).toBe("Bank-Pw-123!");
  });

  it("never stores the PIN or the vault key in plaintext", async () => {
    await vaultWithAccount();
    await setPin(MASTER, PIN);
    const rec = await readQuick();
    const { deviceKey: _k, ...rest } = rec!;
    expect(JSON.stringify(rest)).not.toContain(PIN);
    expect(rec?.deviceKey.extractable).toBe(false);
  });

  it("counts down attempts and requires the Master Password after 5 wrong PINs", async () => {
    expect(MAX_PIN_ATTEMPTS).toBe(5);
    await vaultWithAccount();
    await setPin(MASTER, PIN);
    const first = await unlockWithPin("000000").catch((e: unknown) => e);
    expect(first).toBeInstanceOf(IncorrectPinError);
    expect((first as IncorrectPinError).attemptsLeft).toBe(4);
    for (let i = 0; i < 3; i++) await expect(unlockWithPin("000000")).rejects.toBeInstanceOf(IncorrectPinError);
    await expect(unlockWithPin("000000")).rejects.toBeInstanceOf(PinLockedError);
    // Even the correct PIN is refused now.
    await expect(unlockWithPin(PIN)).rejects.toBeInstanceOf(PinLockedError);
    expect((await getQuickStatus()).pinLocked).toBe(true);
    // Master Password unlock clears the lockout.
    await unlockWithMasterPassword(MASTER);
    expect((await getQuickStatus()).pinLocked).toBe(false);
    expect((await unlockWithPin(PIN)).accounts).toHaveLength(1);
  }, 60_000);

  it("resets attempts after a correct PIN", async () => {
    await vaultWithAccount();
    await setPin(MASTER, PIN);
    await expect(unlockWithPin("111111")).rejects.toBeInstanceOf(IncorrectPinError);
    await unlockWithPin(PIN);
    expect((await getQuickStatus()).pinAttemptsLeft).toBe(5);
  }, 30_000);

  it("forgot PIN: Master Password sets a new PIN and unlocks", async () => {
    await vaultWithAccount();
    await setPin(MASTER, PIN);
    await expect(unlockWithMasterPassword("nope nope nope", "999999")).rejects.toBeInstanceOf(WrongPasswordError);
    const v = await unlockWithMasterPassword(MASTER, "246810");
    expect(v.accounts).toHaveLength(1);
    await expect(unlockWithPin(PIN)).rejects.toBeInstanceOf(IncorrectPinError);
    expect((await unlockWithPin("246810")).accounts).toHaveLength(1);
  }, 60_000);
});

describe("quick unlock and backups", () => {
  it("is never included in an exported backup", async () => {
    const v = await vaultWithAccount();
    await setPin(MASTER, PIN);
    const json = JSON.stringify(await exportBackup(v.meta));
    expect(json).not.toContain("failedAttempts");
    expect(json).not.toContain("deviceKey");
    expect(Object.keys(JSON.parse(json).meta).sort()).toEqual(
      ["autoLockMinutes", "createdAt", "id", "kdf", "prefs", "updatedAt", "version", "wrappedDek"],
    );
  });

  it("is cleared when a backup is restored or the vault is wiped", async () => {
    const v = await vaultWithAccount();
    const backup = await exportBackup(v.meta);
    await setPin(MASTER, PIN);
    await restoreBackup(backup);
    expect((await getQuickStatus()).pinEnabled).toBe(false);
    await setPin(MASTER, PIN);
    await wipeVault();
    expect(await readQuick()).toBeUndefined();
  });
});

describe("legacy biometric data cleanup", () => {
  // Biometric unlock was removed 2026-12-15. A quick record written by an
  // older version may still carry a `biometric` field; reading it must drop
  // that field without touching the PIN wrapper or locking anyone out.
  it("drops a legacy biometric field and keeps PIN unlock working", async () => {
    await vaultWithAccount();
    await setPin(MASTER, PIN);
    const rec = await readQuick();
    await writeQuick({
      ...rec!,
      biometric: { credentialId: "cred", prfSalt: "c2FsdA==", wrappedDek: { iv: "aXY=", ct: "Y3Q=" }, createdAt: 1 },
    } as never);
    expect((await getQuickStatus()).pinEnabled).toBe(true);
    const cleaned = await readQuick();
    expect(cleaned && "biometric" in cleaned).toBe(false);
    expect((await unlockWithPin(PIN)).accounts).toHaveLength(1);
  });

  it("clears a record that only held biometric data; Master Password still unlocks", async () => {
    await vaultWithAccount();
    await setPin(MASTER, PIN);
    const rec = await readQuick();
    await writeQuick({
      id: "quick",
      deviceKey: rec!.deviceKey,
      pin: null,
      biometric: { credentialId: "cred", prfSalt: "c2FsdA==", wrappedDek: { iv: "aXY=", ct: "Y3Q=" }, createdAt: 1 },
    } as never);
    expect((await getQuickStatus()).pinEnabled).toBe(false);
    expect(await readQuick()).toBeUndefined();
    expect((await unlockWithMasterPassword(MASTER)).accounts).toHaveLength(1);
  });
});
