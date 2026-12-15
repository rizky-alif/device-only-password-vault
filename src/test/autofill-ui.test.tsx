import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AutofillScreen } from "@/components/vault/AutofillScreen";
import { SettingsView } from "@/components/vault/SettingsView";
import type { AndroidBridge } from "@/lib/vault/autofill";
import type { Account } from "@/lib/vault/types";

// Android autofill stage 2 UI: unlock first (PIN context + Batal), then
// only matching accounts are offered (name + username, never the
// password), a native pre-selected account needs one confirmation tap,
// and a non-matching accountId is never filled. The Settings panel only
// exists inside the Android app.

const account = (o: Partial<Account>): Account => ({
  id: o.id ?? "id-1",
  name: o.name ?? "Akun",
  username: o.username ?? "",
  email: o.email ?? "",
  password: o.password ?? "rahasia-kuat-123",
  url: o.url ?? "",
  category: o.category ?? "Others",
  notes: "",
  favorite: false,
  createdAt: 1,
  updatedAt: 1,
});

const IG = account({
  id: "ig1",
  name: "Instagram",
  username: "alif.ig",
  password: "sandi-ig-rahasia",
  url: "https://instagram.com",
  category: "Social Media",
});
const IG2 = account({
  id: "ig2",
  name: "Instagram kedua",
  email: "kedua@contoh.id",
  password: "sandi-kedua-rahasia",
  category: "Social Media",
});
const TOKPED = account({
  id: "tp1",
  name: "Tokopedia",
  username: "alif.tp",
  password: "sandi-tp-rahasia",
  url: "https://tokopedia.com",
  category: "Shopping",
});

const vaultState = vi.hoisted(() => ({
  status: "unlocked" as string,
  accounts: [] as Account[],
}));

vi.mock("@/lib/vault/store", () => ({
  useVault: () => ({
    status: vaultState.status,
    error: null,
    accounts: vaultState.accounts,
    customCategories: [],
    meta: { autoLockMinutes: 5, kdf: { memoryKiB: 65536, iterations: 3 } },
    backupState: { id: "backup-state", lastBackupAt: null, changedSinceBackup: false },
    lockReason: null,
    quick: { pinEnabled: true, pinLocked: false, pinAttemptsLeft: 5 },
    unlock: vi.fn(async () => {}),
    unlockWithPin: vi.fn(async () => {}),
    resetPin: vi.fn(async () => {}),
    setPin: vi.fn(async () => {}),
    removePin: vi.fn(async () => {}),
    setAutoLock: vi.fn(async () => {}),
    lock: vi.fn(),
    wipe: vi.fn(async () => {}),
    changePassword: vi.fn(async () => {}),
    exportBackup: vi.fn(async () => ({})),
    markBackupDone: vi.fn(async () => {}),
    restoreBackup: vi.fn(async () => {}),
  }),
}));

function mockBridge(enabled = true): AndroidBridge {
  const bridge: AndroidBridge = {
    syncAutofillIndex: vi.fn(),
    clearAutofillIndex: vi.fn(),
    autofillFill: vi.fn(),
    autofillCancel: vi.fn(),
    isAutofillServiceEnabled: vi.fn(() => enabled),
    openAutofillSettings: vi.fn(),
  };
  window.AndroidBridge = bridge;
  return bridge;
}

beforeEach(() => {
  vaultState.status = "unlocked";
  vaultState.accounts = [IG, IG2, TOKPED];
});

afterEach(() => {
  delete window.AndroidBridge;
  vi.restoreAllMocks();
});

describe("AutofillScreen unlocked", () => {
  it("lists only matching accounts without passwords; tapping fills via bridge", () => {
    const bridge = mockBridge();
    render(<AutofillScreen params={{ webDomain: "instagram.com" }} />);

    expect(screen.getByRole("heading", { name: "Pilih akun" })).toBeTruthy();
    expect(screen.getByText("alif.ig")).toBeTruthy();
    expect(screen.getByText("kedua@contoh.id")).toBeTruthy();
    expect(screen.queryByText("Tokopedia")).toBeNull();
    expect(document.body.textContent).not.toContain("sandi-ig-rahasia");
    expect(document.body.textContent).not.toContain("sandi-kedua-rahasia");

    fireEvent.click(screen.getByRole("button", { name: /Instagram alif\.ig/ }));
    expect(bridge.autofillFill).toHaveBeenCalledWith("ig1", "alif.ig", "sandi-ig-rahasia");
    expect(screen.getByRole("heading", { name: "Mengisi…" })).toBeTruthy();
  });

  it("pre-selected matching account gets a one-tap confirmation + Pilih akun lain", () => {
    const bridge = mockBridge();
    render(<AutofillScreen params={{ accountId: "ig1", packageName: "com.instagram.android" }} />);

    expect(screen.getByRole("heading", { name: "Isi dengan Instagram (alif.ig)?" })).toBeTruthy();
    expect(document.body.textContent).not.toContain("sandi-ig-rahasia");

    fireEvent.click(screen.getByRole("button", { name: "Pilih akun lain" }));
    expect(screen.getByRole("heading", { name: "Pilih akun" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Instagram kedua/ }));
    expect(bridge.autofillFill).toHaveBeenCalledWith(
      "ig2",
      "kedua@contoh.id",
      "sandi-kedua-rahasia",
    );
  });

  it("confirmation Isi button fills the pre-selected account", () => {
    const bridge = mockBridge();
    render(<AutofillScreen params={{ accountId: "ig2", webDomain: "instagram.com" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Isi" }));
    expect(bridge.autofillFill).toHaveBeenCalledWith(
      "ig2",
      "kedua@contoh.id",
      "sandi-kedua-rahasia",
    );
  });

  it("a non-matching accountId is ignored — never offered, never filled", () => {
    const bridge = mockBridge();
    render(<AutofillScreen params={{ accountId: "tp1", webDomain: "instagram.com" }} />);

    expect(screen.queryByText("Tokopedia")).toBeNull();
    expect(screen.getByRole("heading", { name: "Pilih akun" })).toBeTruthy();
    expect(bridge.autofillFill).not.toHaveBeenCalled();
  });

  it("no matches: Indonesian message naming the target + Batal cancels", () => {
    const bridge = mockBridge();
    render(<AutofillScreen params={{ webDomain: "netflix.com" }} />);

    expect(
      screen.getByRole("heading", {
        name: "Tidak ada akun yang cocok untuk netflix.com",
      }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    expect(bridge.autofillCancel).toHaveBeenCalledTimes(1);
    expect(bridge.autofillFill).not.toHaveBeenCalled();
  });

  it("without the bridge (PWA) tapping an account explains instead of filling", () => {
    render(<AutofillScreen params={{ webDomain: "instagram.com" }} />);
    fireEvent.click(screen.getByRole("button", { name: /Instagram alif\.ig/ }));
    expect(screen.getByRole("alert").textContent).toContain("tidak tersedia di sini");
  });
});

describe("AutofillScreen locked / setup", () => {
  it("locked: existing unlock screen with autofill context and Batal", () => {
    const bridge = mockBridge();
    vaultState.status = "locked";
    vaultState.accounts = [];
    render(<AutofillScreen params={{ packageName: "com.instagram.android" }} />);

    expect(screen.getByText("Isi otomatis — masukkan PIN")).toBeTruthy();
    expect(screen.getByText("Enter your 6-digit PIN to unlock.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    expect(bridge.autofillCancel).toHaveBeenCalledTimes(1);
  });

  it("setup: tells the user to open the main app first, with Batal", () => {
    const bridge = mockBridge();
    vaultState.status = "setup";
    vaultState.accounts = [];
    render(<AutofillScreen params={{ webDomain: "instagram.com" }} />);

    expect(screen.getByRole("heading", { name: "Brankas belum dibuat" })).toBeTruthy();
    expect(screen.getByText(/Buka aplikasi My Brankas utama dulu/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    expect(bridge.autofillCancel).toHaveBeenCalledTimes(1);
  });
});

describe("SettingsView isi otomatis panel", () => {
  it("hidden in the PWA (no bridge)", () => {
    render(<SettingsView />);
    expect(screen.queryByText("Isi otomatis")).toBeNull();
    expect(screen.queryByRole("button", { name: "Buka pengaturan isi otomatis" })).toBeNull();
  });

  it("shown in the Android app with status, Samsung steps and settings button", () => {
    const bridge = mockBridge(false);
    render(<SettingsView />);

    expect(screen.getByText("Isi otomatis belum aktif")).toBeTruthy();
    expect(screen.getByText(/PIN tetap diminta dulu/)).toBeTruthy();
    expect(screen.getByText(/Layanan isi otomatis/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Buka pengaturan isi otomatis" }));
    expect(bridge.openAutofillSettings).toHaveBeenCalledTimes(1);
  });

  it("reports aktif when the service is enabled", () => {
    mockBridge(true);
    render(<SettingsView />);
    expect(screen.getByText("Isi otomatis aktif")).toBeTruthy();
  });
});
