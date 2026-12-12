import type { BackupFile, BackupState } from "./types";

/**
 * Backup tracking + export helpers.
 *
 * Only non-secret metadata is tracked (last backup time + a changed flag),
 * stored as its own IndexedDB `meta` record — never inside the exported
 * backup file, and never any plaintext account data.
 */

export const BACKUP_STALE_MS = 30 * 24 * 60 * 60 * 1000;

export const EMPTY_BACKUP_STATE: BackupState = {
  id: "backup-state",
  lastBackupAt: null,
  changedSinceBackup: false,
};

export type BackupReminder = "never" | "changed" | "stale" | null;

/** Why the user should back up now, or null when the backup is fresh. */
export function backupReminder(state: BackupState, now = Date.now()): BackupReminder {
  if (state.lastBackupAt === null) return "never";
  if (state.changedSinceBackup) return "changed";
  if (now - state.lastBackupAt > BACKUP_STALE_MS) return "stale";
  return null;
}

export function backupReminderText(reminder: Exclude<BackupReminder, null>): string {
  switch (reminder) {
    case "never":
      return "Kamu belum pernah membuat backup. Kalau data browser terhapus, Vault lokal ikut hilang.";
    case "changed":
      return "Ada perubahan sejak backup terakhir. Buat backup baru supaya perubahanmu aman.";
    case "stale":
      return "Backup terakhir sudah lebih dari 30 hari. Buat backup baru ya.";
  }
}

export function formatBackupDate(ts: number): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

export function backupFilename(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `brankas-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

export type BackupExportResult =
  "shared" | "downloaded" | "downloaded-after-share-failure" | "cancelled";

type ShareNavigator = {
  canShare?: (data: ShareData) => boolean;
  share?: (data: ShareData) => Promise<void>;
};

function downloadBackup(text: string, filename: string): void {
  const blob = new Blob([text], { type: "application/json" });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/**
 * Share the encrypted backup file via the Web Share API when the browser
 * supports sharing files (Android Chrome: save to Drive/Files/etc.), and
 * fall back to a plain JSON download otherwise. The payload is exactly the
 * existing exportBackup format, so restore stays byte-compatible.
 * Cancelling the share sheet returns "cancelled" instead of throwing.
 *
 * The shared File is typed text/plain (filename stays .json): Chrome on
 * Android rejects sharing application/json files with NotAllowedError
 * ("Permission denied") even when canShare() returned true, which left the
 * export dead-ending in an error toast. Any other share rejection also
 * falls back to a download — export must never dead-end when a download
 * would work. Only a user cancel (AbortError) skips the fallback.
 */
export async function shareOrDownloadBackup(
  backup: BackupFile,
  now = new Date(),
): Promise<BackupExportResult> {
  const filename = backupFilename(now);
  const text = JSON.stringify(backup, null, 2);
  const nav = navigator as unknown as ShareNavigator;
  const file = new File([text], filename, { type: "text/plain" });

  let canShareFile = false;
  try {
    canShareFile = Boolean(
      nav.share && typeof nav.canShare === "function" && nav.canShare({ files: [file] }),
    );
  } catch {
    canShareFile = false;
  }

  if (canShareFile && nav.share) {
    try {
      await nav.share({
        files: [file],
        title: "Backup Brankas",
        text: "File backup Brankas terenkripsi. Simpan di tempat aman terpisah dari HP/browser ini.",
      });
      return "shared";
    } catch (e) {
      if ((e as { name?: unknown } | null)?.name === "AbortError") return "cancelled";
      downloadBackup(text, filename);
      return "downloaded-after-share-failure";
    }
  }

  downloadBackup(text, filename);
  return "downloaded";
}

/**
 * Export orchestration: last-backup is marked ONLY after the share/download
 * actually completes. A cancelled share sheet never marks it.
 */
export async function performBackupExport(deps: {
  getBackup: () => Promise<BackupFile>;
  markDone: (at: number) => Promise<void>;
  exporter?: (backup: BackupFile) => Promise<BackupExportResult>;
  now?: () => number;
}): Promise<BackupExportResult> {
  const backup = await deps.getBackup();
  const result = await (deps.exporter ?? shareOrDownloadBackup)(backup);
  if (result !== "cancelled") {
    await deps.markDone((deps.now ?? Date.now)());
  }
  return result;
}
