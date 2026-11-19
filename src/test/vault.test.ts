// @vitest-environment node
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { DEFAULT_KDF, WrongPasswordError } from "@/lib/vault/crypto";
import { __resetDbForTests, readMeta, readRecords, wipeVault } from "@/lib/vault/db";
import { DEFAULT_GENERATOR, generatePassword, randomInt } from "@/lib/vault/generator";
import { searchAccounts } from "@/lib/vault/search";
import type { Account, AccountInput } from "@/lib/vault/types";
import {
  changeMasterPassword,
  exportBackup,
  InvalidBackupError,
  parseBackup,
  restoreBackup,
  saveAccount,
  setupVault,
  unlockVault,
  verifyBackup,
} from "@/lib/vault/vault";

const MASTER = "correct horse battery staple 42!";
const SECRET = "Sup3r-S3cret-Instagram-Pw!";

const input = (o: Partial<AccountInput> = {}): AccountInput => ({
  name: "Instagram",
  username: "rizky.alif",
  email: "rizky@example.com",
  password: SECRET,
  url: "https://instagram.com",
  category: "Social Media",
  notes: "personal",
  favorite: false,
  ...o,
});

beforeEach(async () => {
  __resetDbForTests();
  await wipeVault();
});

describe("vault encryption", () => {
  it("uses Argon2id with 64 MiB memory and 3 iterations", async () => {
    await setupVault(MASTER);
    const meta = await readMeta();
    expect(meta?.kdf).toMatchObject({ name: "argon2id", memoryKiB: 65536, iterations: 3 });
    expect(DEFAULT_KDF.memoryKiB).toBe(65536);
  });

  it("unlocks with the correct password and rejects a wrong one", async () => {
    const v = await setupVault(MASTER);
    await saveAccount(v.dek, input());
    const unlocked = await unlockVault(MASTER);
    expect(unlocked.accounts[0]!.password).toBe(SECRET);
    await expect(unlockVault("wrong password 123")).rejects.toBeInstanceOf(WrongPasswordError);
  });

  it("never writes the password or master password in plaintext to storage", async () => {
    const v = await setupVault(MASTER);
    await saveAccount(v.dek, input());
    const dump = JSON.stringify({ meta: await readMeta(), records: await readRecords() });
    expect(dump).not.toContain(SECRET);
    expect(dump).not.toContain("Instagram");
    expect(dump).not.toContain("rizky");
    expect(dump).not.toContain(MASTER);
  });

  it("uses a unique IV for every encryption", async () => {
    const v = await setupVault(MASTER);
    const a = await saveAccount(v.dek, input());
    const first = (await readRecords())[0]!.iv;
    await saveAccount(v.dek, input(), a);
    const second = (await readRecords())[0]!.iv;
    expect(first).not.toBe(second);
  });

  it("keeps data after changing the Master Password", async () => {
    const v = await setupVault(MASTER);
    await saveAccount(v.dek, input());
    await changeMasterPassword(v.meta, MASTER, "a brand new master pw 99");
    await expect(unlockVault(MASTER)).rejects.toBeInstanceOf(WrongPasswordError);
    const u = await unlockVault("a brand new master pw 99");
    expect(u.accounts[0]!.password).toBe(SECRET);
  });
});

describe("backup", () => {
  it("exports without plaintext and restores with the backup's password", async () => {
    const v = await setupVault(MASTER);
    await saveAccount(v.dek, input());
    const text = JSON.stringify(await exportBackup(v.meta));
    expect(text).not.toContain(SECRET);
    await wipeVault();
    const backup = parseBackup(text);
    await expect(verifyBackup(backup, "nope nope nope")).rejects.toBeInstanceOf(WrongPasswordError);
    const ok = await verifyBackup(backup, MASTER);
    expect(ok.accounts).toHaveLength(1);
    await restoreBackup(backup);
    expect((await unlockVault(MASTER)).accounts[0]!.name).toBe("Instagram");
  });

  it("rejects invalid and tampered backups", async () => {
    expect(() => parseBackup("{not json")).toThrow(InvalidBackupError);
    expect(() => parseBackup(JSON.stringify({ format: "other" }))).toThrow(InvalidBackupError);
    const v = await setupVault(MASTER);
    await saveAccount(v.dek, input());
    const backup = await exportBackup(v.meta);
    const ct = backup.records[0]!.ct;
    backup.records[0]!.ct = (ct[0] === "A" ? "B" : "A") + ct.slice(1);
    await expect(verifyBackup(parseBackup(JSON.stringify(backup)), MASTER)).rejects.toBeInstanceOf(
      InvalidBackupError,
    );
  });
});

describe("search", () => {
  const acc = (o: Partial<Account>): Account => ({
    ...input(),
    id: Math.random().toString(),
    createdAt: 0,
    updatedAt: 0,
    ...o,
  });
  const list = [
    acc({ name: "Instagram" }),
    acc({ name: "GitHub", username: "dev-rizky", email: "", url: "github.com", category: "Development" }),
    acc({ name: "Gmail", username: "", email: "me@gmail.com", url: "", category: "Email" }),
  ];

  it.each(["instagram", "Instagram", "INSTAGRAM", "InStAgRaM", "  insta  "])(
    "finds Instagram for %j",
    (q) => {
      expect(searchAccounts(list, q).map((a) => a.name)).toContain("Instagram");
    },
  );

  it("matches partial username, email, website and category", () => {
    expect(searchAccounts(list, "DEV-R").map((a) => a.name)).toEqual(["GitHub"]);
    expect(searchAccounts(list, "@GMAIL").map((a) => a.name)).toEqual(["Gmail"]);
    expect(searchAccounts(list, "github.c").map((a) => a.name)).toEqual(["GitHub"]);
    expect(searchAccounts(list, "email").map((a) => a.name)).toContain("Gmail");
  });

  it("filters by category and returns nothing for no match", () => {
    expect(searchAccounts(list, "", "development").map((a) => a.name)).toEqual(["GitHub"]);
    expect(searchAccounts(list, "zzz")).toHaveLength(0);
  });
});

describe("password generator", () => {
  it("defaults to 20 characters", () => {
    expect(DEFAULT_GENERATOR.length).toBe(20);
    expect(generatePassword(DEFAULT_GENERATOR)).toHaveLength(20);
  });

  it("respects selected character sets and excludes ambiguous characters", () => {
    const pw = generatePassword({ ...DEFAULT_GENERATOR, length: 64, symbols: false, excludeAmbiguous: true });
    expect(pw).toMatch(/^[A-Za-z0-9]+$/);
    expect(pw).not.toMatch(/[Il1O0o]/);
    const digits = generatePassword({ length: 30, upper: false, lower: false, numbers: true, symbols: false, excludeAmbiguous: false });
    expect(digits).toMatch(/^\d{30}$/);
  });

  it("produces values in range", () => {
    for (let i = 0; i < 1000; i++) {
      const n = randomInt(7);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(7);
    }
  });
});

describe("Auto-lock", () => {
  beforeEach(async () => {
    __resetDbForTests();
    await wipeVault();
  });

  it("locks after 5 minutes of inactivity by default", async () => {
    await setupVault(MASTER);
    expect((await readMeta())?.autoLockMinutes).toBe(5);
  });
});
