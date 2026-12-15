import { passwordStrength } from "./generator";
import type { Account } from "./types";

/**
 * "Audit keamanan" — a local, read-only health check over the accounts
 * already decrypted on this device. Nothing here touches the network,
 * logs anything, or mutates accounts; findings carry account names and
 * reasons only, never the password itself.
 *
 * PIN entries (category "PIN") are judged as PINs, not passwords: a
 * 6-digit PIN is not "weak" for being short and numeric — that is the
 * format. Only guessable PIN patterns (sequential, repeated, simple
 * repeats) are flagged. A PIN reused across accounts is still flagged,
 * because that is a real risk.
 */

export const OLD_PASSWORD_DAYS = 365;

export type AuditFinding = {
  accountId: string;
  name: string;
  category: string;
  /** Why this account was flagged, in Indonesian, without the secret. */
  reason: string;
};

export type ReusedGroup = {
  /** Accounts sharing the exact same password/PIN. */
  accounts: { accountId: string; name: string; category: string }[];
  /** True when every account in the group is a PIN entry. */
  isPin: boolean;
};

export type AuditResult = {
  totalAccounts: number;
  /** 0–100, or null for an empty vault (a score would be meaningless). */
  score: number | null;
  label: string;
  weak: AuditFinding[];
  reused: ReusedGroup[];
  /** Number of accounts involved in reuse (groups can hold many). */
  reusedAccountCount: number;
  old: AuditFinding[];
  findingCount: number;
};

const COMMON_WORDS = [
  "password",
  "sandi",
  "qwerty",
  "admin",
  "letmein",
  "iloveyou",
  "rahasia",
  "sayang",
  "cinta",
  "indonesia",
  "jakarta",
  "bismillah",
  "welcome",
  "monkey",
  "dragon",
  "football",
  "sunshine",
  "princess",
  "superman",
  "batman",
];

const KEYBOARD_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "1234567890", "abcdefghijklmnopqrstuvwxyz"];

function isPinEntry(account: Pick<Account, "category">): boolean {
  return account.category.trim().toLocaleLowerCase() === "pin";
}

/** Guessable PIN patterns: 123456, 654321, 111111, 121212, 123123, 112233… */
export function weakPinReason(pin: string): string | null {
  if (!/^\d+$/.test(pin)) return null; // not PIN-shaped; judged as a password elsewhere
  if (/^(\d)\1+$/.test(pin)) return "PIN semua angkanya sama, sangat mudah ditebak";
  const digits = [...pin].map(Number);
  const diffs = digits.slice(1).map((d, i) => d - (digits[i] ?? 0));
  if (diffs.every((d) => d === 1) || diffs.every((d) => d === -1)) {
    return "PIN berurutan, sangat mudah ditebak";
  }
  // Simple repeating unit: 121212, 123123, 11221122…
  for (let unit = 1; unit <= pin.length / 2; unit++) {
    if (pin.length % unit === 0 && pin.slice(0, unit).repeat(pin.length / unit) === pin) {
      return "PIN pola berulang, mudah ditebak";
    }
  }
  // Doubled pairs: 112233, 445566…
  if (pin.length % 2 === 0) {
    let pairs = true;
    for (let i = 0; i < pin.length; i += 2) if (pin[i] !== pin[i + 1]) pairs = false;
    if (pairs) return "PIN pola berpasangan, mudah ditebak";
  }
  return null;
}

function hasSequenceRun(pw: string, run = 5): boolean {
  const lower = pw.toLocaleLowerCase();
  for (const row of KEYBOARD_ROWS) {
    for (const seq of [row, [...row].reverse().join("")]) {
      for (let i = 0; i + run <= seq.length; i++) {
        if (lower.includes(seq.slice(i, i + run))) return true;
      }
    }
  }
  return false;
}

/** Reasons a non-PIN password counts as weak; empty array = acceptable. */
export function weakPasswordReasons(account: Pick<Account, "name" | "username" | "email" | "password">): string[] {
  const pw = account.password;
  if (!pw) return ["Password kosong"];
  const reasons: string[] = [];
  const classes =
    Number(/[a-z]/.test(pw)) + Number(/[A-Z]/.test(pw)) + Number(/\d/.test(pw)) + Number(/[^A-Za-z0-9]/.test(pw));

  if (pw.length < 8) reasons.push("terlalu pendek (kurang dari 8 karakter)");
  else if (pw.length < 12 && classes <= 2) reasons.push("pendek dan kurang variasi karakter");
  if (/^\d+$/.test(pw)) reasons.push("hanya angka");
  const lower = pw.toLocaleLowerCase();
  if (COMMON_WORDS.some((w) => lower.includes(w))) reasons.push("mengandung kata yang umum dipakai");
  if (hasSequenceRun(pw)) reasons.push("mengandung urutan yang mudah ditebak (mis. abcde / 12345 / qwerty)");
  if (/(.)\1{2,}/.test(pw)) reasons.push("ada karakter yang diulang-ulang");
  const tokens = [account.name, account.username, account.email.split("@")[0] ?? ""]
    .map((t) => t.trim().toLocaleLowerCase())
    .filter((t) => t.length >= 4);
  if (tokens.some((t) => lower.includes(t))) reasons.push("mengandung nama akun/username sendiri");
  if (reasons.length === 0 && passwordStrength(pw).score === 0) reasons.push("terlalu mudah ditebak");
  return reasons;
}

function scoreLabel(score: number): string {
  return score >= 90 ? "Sangat baik" : score >= 75 ? "Baik" : score >= 50 ? "Cukup" : "Lemah";
}

export function auditVault(accounts: Account[], now: number = Date.now()): AuditResult {
  const weak: AuditFinding[] = [];
  const old: AuditFinding[] = [];

  for (const a of accounts) {
    if (isPinEntry(a)) {
      const reason = weakPinReason(a.password);
      if (reason) weak.push({ accountId: a.id, name: a.name, category: a.category, reason });
    } else {
      const reasons = weakPasswordReasons(a);
      if (reasons.length > 0) {
        weak.push({
          accountId: a.id,
          name: a.name,
          category: a.category,
          reason: `Password ${reasons.join(", ")}`,
        });
      }
    }

    // Age uses the entry's last-changed date; entries without a usable
    // date are skipped rather than guessed at.
    if (Number.isFinite(a.updatedAt) && a.updatedAt > 0) {
      const ageDays = Math.floor((now - a.updatedAt) / 86_400_000);
      if (ageDays > OLD_PASSWORD_DAYS) {
        const months = Math.floor(ageDays / 30);
        old.push({
          accountId: a.id,
          name: a.name,
          category: a.category,
          reason: `Terakhir diubah ±${months} bulan lalu — pertimbangkan diganti`,
        });
      }
    }
  }

  const byPassword = new Map<string, Account[]>();
  for (const a of accounts) {
    if (!a.password) continue;
    const group = byPassword.get(a.password) ?? [];
    group.push(a);
    byPassword.set(a.password, group);
  }
  const reused: ReusedGroup[] = [...byPassword.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({
      accounts: g.map((a) => ({ accountId: a.id, name: a.name, category: a.category })),
      isPin: g.every(isPinEntry),
    }))
    .sort((x, y) => y.accounts.length - x.accounts.length);
  const reusedAccountCount = reused.reduce((n, g) => n + g.accounts.length, 0);

  let score: number | null = null;
  if (accounts.length > 0) {
    let deductions = 0;
    deductions += Math.min(45, weak.length * 8);
    deductions += Math.min(
      40,
      reused.reduce((n, g) => n + 12 + (g.accounts.length - 2) * 4, 0),
    );
    deductions += Math.min(15, old.length * 3);
    score = Math.max(0, 100 - deductions);
  }

  return {
    totalAccounts: accounts.length,
    score,
    label: score === null ? "Belum ada akun" : scoreLabel(score),
    weak,
    reused,
    reusedAccountCount,
    old,
    findingCount: weak.length + reusedAccountCount + old.length,
  };
}
