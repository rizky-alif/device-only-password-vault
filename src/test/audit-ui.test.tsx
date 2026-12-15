import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuditView } from "@/components/vault/AuditView";
import { Dashboard } from "@/components/vault/Dashboard";
import { DEFAULT_CATEGORIES } from "@/lib/vault/categories";
import type { Account } from "@/lib/vault/types";

// "Audit keamanan" UI: score + findings from local data, tapping a
// finding opens that account, and the password itself is never shown.

const DAY = 86_400_000;
const now = Date.now();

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
  createdAt: now - 30 * DAY,
  updatedAt: o.updatedAt ?? now - 30 * DAY,
});

const ACCOUNTS: Account[] = [
  account({ id: "weak1", name: "Gmail Contoh", category: "Email", password: "sandi123" }),
  account({ id: "reuse1", name: "Instagram Contoh", category: "Social Media", password: "SamaPersis!234" }),
  account({ id: "reuse2", name: "TikTok Contoh", category: "Social Media", password: "SamaPersis!234" }),
  account({ id: "pin1", name: "Pin DANA Contoh", category: "PIN", password: "483920" }),
  account({
    id: "old1",
    name: "Akun Lama Contoh",
    category: "Work",
    password: "UnikBanget!789",
    updatedAt: now - 400 * DAY,
  }),
];

const vaultState = vi.hoisted(() => ({ accounts: [] as Account[] }));

vi.mock("@/lib/vault/store", () => ({
  useVault: () => ({
    accounts: vaultState.accounts,
    categories: [...DEFAULT_CATEGORIES],
    backupState: { id: "backup-state", lastBackupAt: now, changedSinceBackup: false },
    customCategories: [],
    meta: null,
    status: "unlocked",
    exportBackup: vi.fn(async () => "{}"),
    markBackupDone: vi.fn(async () => {}),
  }),
}));

describe("AuditView", () => {
  beforeEach(() => {
    vaultState.accounts = ACCOUNTS;
  });

  it("shows the score and grouped findings without showing any password", () => {
    render(<AuditView navigate={vi.fn()} back={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Audit keamanan" })).toBeTruthy();
    expect(screen.getByText(/Skor kesehatan brankas:/)).toBeTruthy();
    expect(screen.getByText("Gmail Contoh")).toBeTruthy();
    expect(screen.getByText("Instagram Contoh")).toBeTruthy();
    expect(screen.getByText("TikTok Contoh")).toBeTruthy();
    expect(screen.getByText("Akun Lama Contoh")).toBeTruthy();
    // The ordinary PIN is not flagged.
    expect(screen.queryByText("Pin DANA Contoh")).toBeNull();
    // No secret is rendered anywhere in the audit list.
    expect(document.body.textContent).not.toContain("sandi123");
    expect(document.body.textContent).not.toContain("SamaPersis!234");
    expect(document.body.textContent).not.toContain("483920");
  });

  it("tapping a finding opens that account", () => {
    const navigate = vi.fn();
    render(<AuditView navigate={navigate} back={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Gmail Contoh/ }));
    expect(navigate).toHaveBeenCalledWith({ name: "detail", id: "weak1" });
  });

  it("shows a positive state when there are no findings", () => {
    vaultState.accounts = [
      account({ id: "a", name: "Gmail", password: "Kx9!mQ2$vR8#nL4p" }),
      account({ id: "b", name: "Pin Bank", category: "PIN", password: "739201" }),
    ];
    render(<AuditView navigate={vi.fn()} back={vi.fn()} />);
    expect(screen.getByText("Brankasmu sehat")).toBeTruthy();
    expect(screen.getByText("100")).toBeTruthy();
  });

  it("shows an empty state instead of a score for an empty vault", () => {
    vaultState.accounts = [];
    render(<AuditView navigate={vi.fn()} back={vi.fn()} />);
    expect(screen.getByText("Belum ada akun untuk diaudit")).toBeTruthy();
    expect(screen.queryByText(/Skor kesehatan brankas:/)).toBeNull();
  });
});

describe("Dashboard audit card", () => {
  beforeEach(() => {
    vaultState.accounts = ACCOUNTS;
  });

  it("shows the audit card with the score and opens the audit", () => {
    const navigate = vi.fn();
    render(<Dashboard navigate={navigate} query="" setQuery={vi.fn()} />);
    const card = screen.getByRole("button", { name: /Audit keamanan/ });
    expect(card.textContent).toMatch(/Skor \d+\/100/);
    fireEvent.click(card);
    expect(navigate).toHaveBeenCalledWith({ name: "audit" });
  });
});
