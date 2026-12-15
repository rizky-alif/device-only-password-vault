import { describe, expect, it } from "vitest";

import { auditVault, weakPasswordReasons, weakPinReason } from "@/lib/vault/audit";
import type { Account } from "@/lib/vault/types";

// "Audit keamanan": local, read-only. PIN entries are judged as PINs —
// a random 6-digit PIN is not weak; guessable patterns are.

const NOW = new Date("2026-12-15T12:00:00Z").getTime();
const DAY = 86_400_000;

const account = (o: Partial<Account>): Account => ({
  id: o.id ?? "id-1",
  name: o.name ?? "Akun",
  username: o.username ?? "",
  email: o.email ?? "",
  password: o.password ?? "Kx9!mQ2$vR8#nL4p",
  url: "",
  category: o.category ?? "Others",
  notes: "",
  favorite: false,
  createdAt: NOW - 30 * DAY,
  updatedAt: o.updatedAt ?? NOW - 30 * DAY,
});

describe("weakPinReason", () => {
  it("flags sequential, repeated, and patterned PINs", () => {
    expect(weakPinReason("123456")).toBeTruthy();
    expect(weakPinReason("654321")).toBeTruthy();
    expect(weakPinReason("111111")).toBeTruthy();
    expect(weakPinReason("121212")).toBeTruthy();
    expect(weakPinReason("123123")).toBeTruthy();
    expect(weakPinReason("112233")).toBeTruthy();
  });

  it("accepts an ordinary random-looking PIN", () => {
    expect(weakPinReason("483920")).toBeNull();
    expect(weakPinReason("739201")).toBeNull();
  });
});

describe("weakPasswordReasons", () => {
  it("flags short, numeric-only, common-word, sequence, and name-based passwords", () => {
    expect(weakPasswordReasons(account({ password: "abc123" })).length).toBeGreaterThan(0);
    expect(weakPasswordReasons(account({ password: "84736291" })).length).toBeGreaterThan(0);
    expect(weakPasswordReasons(account({ password: "Password123!" })).length).toBeGreaterThan(0);
    expect(weakPasswordReasons(account({ password: "qwertyuiop1!" })).length).toBeGreaterThan(0);
    expect(
      weakPasswordReasons(account({ name: "Instagram", password: "instagram2024!" })).length,
    ).toBeGreaterThan(0);
  });

  it("accepts a strong password and a long passphrase", () => {
    expect(weakPasswordReasons(account({ password: "Kx9!mQ2$vR8#nL4p" }))).toEqual([]);
    expect(weakPasswordReasons(account({ password: "kucing makan ikan di dapur" }))).toEqual([]);
  });
});

describe("auditVault", () => {
  it("does not flag a random 6-digit PIN in the PIN category as weak", () => {
    const r = auditVault([account({ name: "Pin DANA", category: "PIN", password: "483920" })], NOW);
    expect(r.weak).toEqual([]);
    expect(r.score).toBe(100);
    expect(r.label).toBe("Sangat baik");
  });

  it("flags a patterned PIN and a weak password", () => {
    const r = auditVault(
      [
        account({ id: "p1", name: "Pin Shopee", category: "PIN", password: "123456" }),
        account({ id: "w1", name: "Gmail", category: "Email", password: "sandi123" }),
      ],
      NOW,
    );
    expect(r.weak.map((f) => f.accountId).sort()).toEqual(["p1", "w1"]);
    expect(r.score).toBeLessThan(100);
  });

  it("groups reused passwords and reused PINs", () => {
    const r = auditVault(
      [
        account({ id: "a", name: "Instagram", password: "SamaPersis!234" }),
        account({ id: "b", name: "TikTok", password: "SamaPersis!234" }),
        account({ id: "c", name: "Pin DANA", category: "PIN", password: "483920" }),
        account({ id: "d", name: "Pin OVO", category: "PIN", password: "483920" }),
        account({ id: "e", name: "Gmail", password: "BedaSendiri!987" }),
      ],
      NOW,
    );
    expect(r.reused).toHaveLength(2);
    expect(r.reusedAccountCount).toBe(4);
    expect(r.reused.find((g) => g.isPin)?.accounts.map((x) => x.accountId).sort()).toEqual(["c", "d"]);
    expect(r.reused.find((g) => !g.isPin)?.accounts.map((x) => x.accountId).sort()).toEqual(["a", "b"]);
  });

  it("flags entries unchanged for over 12 months and skips unknown dates", () => {
    const r = auditVault(
      [
        account({ id: "old", name: "Lama", updatedAt: NOW - 400 * DAY }),
        account({ id: "new", name: "Baru", updatedAt: NOW - 10 * DAY, password: "LainLagi!555x" }),
        account({ id: "unknown", name: "Tanpa Tanggal", updatedAt: 0, password: "UnikBanget!789" }),
      ],
      NOW,
    );
    expect(r.old.map((f) => f.accountId)).toEqual(["old"]);
  });

  it("empty vault has no score; clean vault scores 100 with no findings", () => {
    const empty = auditVault([], NOW);
    expect(empty.score).toBeNull();
    expect(empty.findingCount).toBe(0);

    const clean = auditVault(
      [
        account({ id: "a", name: "Gmail", password: "Kx9!mQ2$vR8#nL4p" }),
        account({ id: "b", name: "Pin Bank", category: "PIN", password: "739201" }),
      ],
      NOW,
    );
    expect(clean.score).toBe(100);
    expect(clean.findingCount).toBe(0);
  });

  it("score drops as findings pile up and never below 0", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      account({ id: `w${i}`, name: `Akun ${i}`, password: "abc123", updatedAt: NOW - 500 * DAY }),
    );
    const r = auditVault(many, NOW);
    expect(r.score).toBe(0);
    expect(r.label).toBe("Lemah");
  });

  it("findings never carry the password itself", () => {
    const r = auditVault([account({ name: "Gmail", password: "sandi123" })], NOW);
    expect(JSON.stringify(r)).not.toContain("sandi123");
  });
});
