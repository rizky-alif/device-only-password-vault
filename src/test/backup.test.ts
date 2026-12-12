import "fake-indexeddb/auto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BACKUP_FILE_ACCEPT,
  BACKUP_STALE_MS,
  backupFilename,
  backupShareFilename,
  backupReminder,
  EMPTY_BACKUP_STATE,
  performBackupExport,
  shareOrDownloadBackup,
} from "@/lib/vault/backup";
import {
  __resetDbForTests,
  getPersistentStorageStatus,
  readBackupState,
  requestPersistentStorage,
  wipeVault,
  writeBackupState,
} from "@/lib/vault/db";
import type { BackupFile, BackupState } from "@/lib/vault/types";

const state = (o: Partial<BackupState> = {}): BackupState => ({
  id: "backup-state",
  lastBackupAt: 1_000_000,
  changedSinceBackup: false,
  ...o,
});

const backup = { format: "my-password-vault-backup" } as unknown as BackupFile;

describe("backup reminder", () => {
  const now = 1_000_000 + BACKUP_STALE_MS;

  it("warns when never backed up", () => {
    expect(backupReminder(EMPTY_BACKUP_STATE, now)).toBe("never");
    expect(backupReminder(state({ lastBackupAt: null }), now)).toBe("never");
  });

  it("warns when contents changed since backup, even if recent", () => {
    expect(backupReminder(state({ lastBackupAt: now, changedSinceBackup: true }), now)).toBe(
      "changed",
    );
  });

  it("warns when backup is older than 30 days", () => {
    expect(backupReminder(state(), now + 1)).toBe("stale");
  });

  it("is quiet for a fresh, unchanged backup", () => {
    expect(backupReminder(state({ lastBackupAt: now }), now)).toBeNull();
    expect(backupReminder(state(), now)).toBeNull();
  });
});

describe("backup filename", () => {
  it("is dated and clear", () => {
    expect(backupFilename(new Date(2026, 11, 12))).toBe("brankas-backup-2026-12-12.json");
  });

  it("shares as .txt so Chrome Android's share allowlist accepts it", () => {
    expect(backupShareFilename(new Date(2026, 11, 12))).toBe("brankas-backup-2026-12-12.txt");
  });

  it("restore accept list covers downloaded .json and shared .txt", () => {
    for (const part of ["application/json", ".json", "text/plain", ".txt"]) {
      expect(BACKUP_FILE_ACCEPT.split(",")).toContain(part);
    }
  });
});

describe("performBackupExport marking", () => {
  it("marks last-backup only after a successful export", async () => {
    const markDone = vi.fn(async () => {});
    const result = await performBackupExport({
      getBackup: async () => backup,
      markDone,
      exporter: async () => "shared",
      now: () => 4242,
    });
    expect(result).toBe("shared");
    expect(markDone).toHaveBeenCalledWith(4242);
  });

  it("marks after a download fallback following share failure", async () => {
    const markDone = vi.fn(async () => {});
    const result = await performBackupExport({
      getBackup: async () => backup,
      markDone,
      exporter: async () => "downloaded-after-share-failure",
      now: () => 777,
    });
    expect(result).toBe("downloaded-after-share-failure");
    expect(markDone).toHaveBeenCalledWith(777);
  });

  it("does not mark when the share sheet is cancelled", async () => {
    const markDone = vi.fn(async () => {});
    const result = await performBackupExport({
      getBackup: async () => backup,
      markDone,
      exporter: async () => "cancelled",
    });
    expect(result).toBe("cancelled");
    expect(markDone).not.toHaveBeenCalled();
  });

  it("does not mark when export throws", async () => {
    const markDone = vi.fn(async () => {});
    await expect(
      performBackupExport({
        getBackup: async () => backup,
        markDone,
        exporter: async () => {
          throw new Error("nope");
        },
      }),
    ).rejects.toThrow("nope");
    expect(markDone).not.toHaveBeenCalled();
  });
});

describe("shareOrDownloadBackup", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shares the file when the browser supports file sharing", async () => {
    const share = vi.fn(async (_data: ShareData) => {});
    vi.stubGlobal("navigator", {
      share,
      canShare: (d: ShareData) => Boolean(d.files?.length),
    });
    await expect(shareOrDownloadBackup(backup, new Date(2026, 11, 12))).resolves.toBe("shared");
    const arg = share.mock.calls[0]![0];
    // .txt name + text/plain type: Chrome Android's share allowlist
    // rejects .json files (typed application/json AND named .json), so
    // the Drive share sheet never appeared. Payload stays identical.
    expect(arg.files?.[0]?.name).toBe("brankas-backup-2026-12-12.txt");
    expect(arg.files?.[0]?.type).toBe("text/plain");
    expect(arg.files?.[0]?.size).toBe(new Blob([JSON.stringify(backup, null, 2)]).size);
  });

  it("returns cancelled on AbortError and does not download", async () => {
    vi.stubGlobal("navigator", {
      share: async () => {
        throw new DOMException("cancelled", "AbortError");
      },
      canShare: () => true,
    });
    const createElement = vi.spyOn(document, "createElement");
    await expect(shareOrDownloadBackup(backup)).resolves.toBe("cancelled");
    expect(createElement).not.toHaveBeenCalledWith("a");
  });

  it("falls back to download when share is rejected (Permission denied)", async () => {
    vi.stubGlobal("navigator", {
      share: async () => {
        throw new DOMException("Permission denied", "NotAllowedError");
      },
      canShare: () => true,
    });
    const click = vi.fn();
    const anchor = { href: "", download: "", click, remove: vi.fn() };
    vi.spyOn(document, "createElement").mockReturnValue(anchor as unknown as HTMLElement);
    vi.spyOn(document.body, "appendChild").mockImplementation((n) => n);
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: () => "blob:fake",
      revokeObjectURL: vi.fn(),
    });
    await expect(shareOrDownloadBackup(backup, new Date(2026, 11, 12))).resolves.toBe(
      "downloaded-after-share-failure",
    );
    expect(anchor.download).toBe("brankas-backup-2026-12-12.json");
    expect(click).toHaveBeenCalled();
  });

  it("falls back to download when file sharing is unsupported", async () => {
    vi.stubGlobal("navigator", {});
    const click = vi.fn();
    const anchor = { href: "", download: "", click, remove: vi.fn() };
    vi.spyOn(document, "createElement").mockReturnValue(anchor as unknown as HTMLElement);
    vi.spyOn(document.body, "appendChild").mockImplementation((n) => n);
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: () => "blob:fake",
      revokeObjectURL: vi.fn(),
    });
    await expect(shareOrDownloadBackup(backup, new Date(2026, 11, 12))).resolves.toBe("downloaded");
    expect(anchor.download).toBe("brankas-backup-2026-12-12.json");
    expect(click).toHaveBeenCalled();
  });
});

describe("persistent storage status", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("maps persisted / not-persisted / unsupported", async () => {
    vi.stubGlobal("navigator", { storage: { persisted: async () => true } });
    await expect(getPersistentStorageStatus()).resolves.toBe("persisted");
    vi.stubGlobal("navigator", { storage: { persisted: async () => false } });
    await expect(getPersistentStorageStatus()).resolves.toBe("not-persisted");
    vi.stubGlobal("navigator", {});
    await expect(getPersistentStorageStatus()).resolves.toBe("unsupported");
  });

  it("requests protection and reports the resulting status", async () => {
    let persisted = false;
    vi.stubGlobal("navigator", {
      storage: {
        persisted: async () => persisted,
        persist: async () => {
          persisted = true;
          return true;
        },
      },
    });
    await expect(requestPersistentStorage()).resolves.toBe("persisted");

    vi.stubGlobal("navigator", {
      storage: { persisted: async () => false, persist: async () => false },
    });
    await expect(requestPersistentStorage()).resolves.toBe("not-persisted");
  });
});

describe("backup state storage", () => {
  beforeEach(async () => {
    __resetDbForTests();
    await wipeVault();
  });

  it("persists non-secret state and wipe clears it", async () => {
    await writeBackupState(state({ changedSinceBackup: true }));
    expect(await readBackupState()).toEqual(state({ changedSinceBackup: true }));
    await wipeVault();
    expect(await readBackupState()).toBeUndefined();
  });
});
