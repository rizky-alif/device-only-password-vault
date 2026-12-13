import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BackupReminderBanner } from "@/components/vault/BackupReminder";
import { SettingsView } from "@/components/vault/SettingsView";
import type { BackupFile, BackupState } from "@/lib/vault/types";

// Explicit "Download backup" button (banner + Settings): on desktop
// Windows the share sheet has no Google Drive target and its OneDrive
// target resolved without the file ever landing in OneDrive, so the
// backup was marked done with no file anywhere (2026-12-13). The button
// must download brankas-backup-YYYY-MM-DD.json directly and mark the
// backup done; the share path stays untouched for phones.

const backup = { format: "my-password-vault-backup" } as unknown as BackupFile;

const vaultState = vi.hoisted(() => ({
  backupState: {
    id: "backup-state",
    lastBackupAt: null,
    changedSinceBackup: true,
  } as BackupState,
  exportBackup: vi.fn(async () => ({ format: "my-password-vault-backup" })),
  markBackupDone: vi.fn(async (_at: number) => {}),
}));

vi.mock("@/lib/vault/store", () => ({
  useVault: () => ({
    accounts: [],
    customCategories: [],
    meta: { autoLockMinutes: 5, kdf: { memoryKiB: 65536, iterations: 3 } },
    status: "unlocked",
    backupState: vaultState.backupState,
    exportBackup: vaultState.exportBackup,
    markBackupDone: vaultState.markBackupDone,
    setAutoLock: vi.fn(async () => {}),
    lock: vi.fn(),
    wipe: vi.fn(async () => {}),
    changePassword: vi.fn(async () => {}),
    restoreBackup: vi.fn(async () => {}),
    quick: {
      pinEnabled: false,
      pinLocked: false,
      pinAttemptsLeft: 5,
      biometricEnabled: false,
    },
    setPin: vi.fn(async () => {}),
    removePin: vi.fn(async () => {}),
    setBiometric: vi.fn(async () => {}),
    removeBiometric: vi.fn(async () => {}),
  }),
}));

function stubDownload() {
  const click = vi.fn();
  const anchor = { href: "", download: "", click, remove: vi.fn() };
  const realCreateElement = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation(((tag: string) =>
    tag === "a" ? anchor : realCreateElement(tag)) as typeof document.createElement);
  const realAppendChild = document.body.appendChild.bind(document.body);
  vi.spyOn(document.body, "appendChild").mockImplementation(((n: Node) =>
    (n as unknown) === anchor ? n : realAppendChild(n)) as typeof document.body.appendChild);
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: () => "blob:fake",
    revokeObjectURL: vi.fn(),
  });
  return { anchor, click };
}

describe("Download backup button", () => {
  beforeEach(() => {
    vaultState.backupState = {
      id: "backup-state",
      lastBackupAt: null,
      changedSinceBackup: true,
    };
    vaultState.exportBackup.mockClear();
    vaultState.exportBackup.mockResolvedValue(backup as never);
    vaultState.markBackupDone.mockClear();
    vaultState.markBackupDone.mockImplementation(async (at: number) => {
      vaultState.backupState = {
        id: "backup-state",
        lastBackupAt: at,
        changedSinceBackup: false,
      };
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("banner: downloads the .json backup, marks done, banner disappears", async () => {
    const { anchor, click } = stubDownload();
    const { rerender } = render(<BackupReminderBanner />);

    expect(screen.getByText("Segera buat backup Vault")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Download backup/ }));

    await waitFor(() => expect(vaultState.markBackupDone).toHaveBeenCalled());
    expect(anchor.download).toMatch(/^brankas-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(click).toHaveBeenCalled();

    rerender(<BackupReminderBanner />);
    expect(screen.queryByText("Segera buat backup Vault")).toBeNull();
  });

  it("Settings: downloads the .json backup and marks done", async () => {
    const { anchor, click } = stubDownload();
    render(<SettingsView />);

    fireEvent.click(screen.getByRole("button", { name: /Download backup/ }));

    await waitFor(() => expect(vaultState.markBackupDone).toHaveBeenCalled());
    expect(anchor.download).toMatch(/^brankas-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(click).toHaveBeenCalled();
  });

  it("does not mark done when preparing the backup fails", async () => {
    stubDownload();
    vaultState.exportBackup.mockRejectedValue(new Error("vault locked") as never);
    render(<BackupReminderBanner />);

    fireEvent.click(screen.getByRole("button", { name: /Download backup/ }));

    await waitFor(() => expect(vaultState.exportBackup).toHaveBeenCalled());
    // Give the rejected export a tick to settle before asserting.
    await new Promise((r) => setTimeout(r, 0));
    expect(vaultState.markBackupDone).not.toHaveBeenCalled();
    expect(screen.getByText("Segera buat backup Vault")).toBeTruthy();
  });
});
