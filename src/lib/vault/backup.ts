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

function backupDateStamp(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Download fallback filename: a plain .json backup file. */
export function backupFilename(now = new Date()): string {
  return `brankas-backup-${backupDateStamp(now)}.json`;
}

/**
 * Share-sheet filename: .txt + text/plain. Chrome on Android only shares
 * files whose extension AND MIME type are on its allowlist — a .json name
 * is rejected (canShare false / NotAllowedError "Permission denied") even
 * when the File is typed text/plain, so the share sheet never appeared and
 * export always fell back to download. The payload is byte-identical; only
 * the shared name differs. Restore accepts both .json and .txt backups.
 */
export function backupShareFilename(now = new Date()): string {
  return `brankas-backup-${backupDateStamp(now)}.txt`;
}

/** File-picker accept list for restore: downloaded .json and shared .txt. */
export const BACKUP_FILE_ACCEPT = "application/json,.json,text/plain,.txt";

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
 * The shared File is named .txt and typed text/plain (see
 * backupShareFilename): Chrome on Android rejects sharing .json files —
 * application/json-typed ones with NotAllowedError "Permission denied"
 * despite canShare(), and .json-named text/plain ones silently — so the
 * Drive share sheet never appeared. Any share rejection still falls back
 * to a .json download — export must never dead-end when a download would
 * work. Only a user cancel (AbortError) skips the fallback.
 */
export async function shareOrDownloadBackup(
  backup: BackupFile,
  now = new Date(),
): Promise<BackupExportResult> {
  const filename = backupFilename(now);
  const text = JSON.stringify(backup, null, 2);
  const nav = navigator as unknown as ShareNavigator;
  const file = new File([text], backupShareFilename(now), { type: "text/plain" });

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
 * Direct download export, bypassing the share sheet entirely. Needed on
 * desktop: the Windows share sheet has no Google Drive target, and its
 * OneDrive target resolved as if it had saved while the file never landed
 * in OneDrive — so the backup was marked done with no file anywhere
 * (2026-12-13). The explicit "Download backup" button always downloads
 * the same encrypted payload as brankas-backup-YYYY-MM-DD.json, which the
 * user then moves to Drive/OneDrive themselves.
 */
export async function downloadBackupExport(
  backup: BackupFile,
  now = new Date(),
): Promise<BackupExportResult> {
  downloadBackup(JSON.stringify(backup, null, 2), backupFilename(now));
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
