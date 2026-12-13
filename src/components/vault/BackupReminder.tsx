import { AlertTriangle, Download, Loader2, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  backupReminder,
  backupReminderText,
  downloadBackupExport,
  performBackupExport,
} from "@/lib/vault/backup";
import { useVault } from "@/lib/vault/store";
import type { BackupFile } from "@/lib/vault/types";

/**
 * Export flow shared by Dashboard banner + Settings: Web Share with file on
 * Android when supported, JSON download fallback, plus an explicit
 * "Download backup" that skips the share sheet entirely — the Windows
 * desktop share sheet has no Google Drive target and its OneDrive target
 * once resolved without the file ever landing in OneDrive, marking the
 * backup done with no file anywhere (2026-12-13). Last-backup is marked
 * only after the share/download completes; cancelling never marks it.
 *
 * The encrypted backup is prepared eagerly (in memory only) whenever the
 * vault contents change, so tapping Export reaches navigator.share with the
 * tap's user activation still fresh — awaiting IndexedDB reads between tap
 * and share can get the share rejected. The prepared copy is invalidated on
 * any account/meta/category change and dropped on unmount (lock), so it can
 * never be stale; if none is ready, export reads fresh and the download
 * fallback still guarantees a file.
 */
export function useBackupExport() {
  const { accounts, customCategories, exportBackup, markBackupDone, meta, status } = useVault();
  const [exporting, setExporting] = useState(false);
  const preparedRef = useRef<BackupFile | null>(null);
  const exportBackupRef = useRef(exportBackup);
  exportBackupRef.current = exportBackup;

  useEffect(() => {
    preparedRef.current = null;
    if (status !== "unlocked") return;
    let cancelled = false;
    exportBackupRef
      .current()
      .then((backup) => {
        if (!cancelled) preparedRef.current = backup;
      })
      .catch(() => {
        if (!cancelled) preparedRef.current = null;
      });
    return () => {
      cancelled = true;
      preparedRef.current = null;
    };
  }, [accounts, customCategories, meta, status]);

  const onExport = async () => {
    setExporting(true);
    try {
      const result = await performBackupExport({
        getBackup: async () => preparedRef.current ?? exportBackupRef.current(),
        markDone: markBackupDone,
      });
      if (result === "cancelled") {
        toast.info("Backup dibatalkan", {
          description: "Belum ditandai tersimpan. Coba lagi dan simpan filenya ya.",
        });
      } else if (result === "downloaded-after-share-failure") {
        toast.info("Backup terunduh", {
          description:
            "Menu berbagi tidak bisa dibuka, jadi file backup diunduh ke folder Download. Pindahkan ke tempat aman terpisah, misalnya Google Drive.",
        });
      } else {
        toast.success("Backup terenkripsi tersimpan", {
          description:
            "Simpan file backup di tempat aman terpisah dari HP/browser ini, misalnya Google Drive atau flashdisk.",
        });
      }
    } catch (e) {
      toast.error("Backup gagal", {
        description: e instanceof Error ? e.message : "Coba lagi ya.",
      });
    } finally {
      setExporting(false);
    }
  };

  const onDownload = async () => {
    setExporting(true);
    try {
      await performBackupExport({
        getBackup: async () => preparedRef.current ?? exportBackupRef.current(),
        markDone: markBackupDone,
        exporter: downloadBackupExport,
      });
      toast.success("Backup terunduh", {
        description:
          "File backup masuk folder Download. Pindahkan ke tempat aman terpisah, misalnya Google Drive atau OneDrive.",
      });
    } catch (e) {
      toast.error("Backup gagal", {
        description: e instanceof Error ? e.message : "Coba lagi ya.",
      });
    } finally {
      setExporting(false);
    }
  };

  return { exporting, onExport, onDownload };
}

/**
 * Persistent backup reminder. Not dismissible: it stays until a backup is
 * actually completed, and reappears when contents change or backup is stale.
 */
export function BackupReminderBanner() {
  const { backupState } = useVault();
  const { exporting, onExport, onDownload } = useBackupExport();
  const reminder = backupReminder(backupState);
  if (!reminder) return null;

  return (
    <div
      role="alert"
      className="flex gap-3 rounded-2xl border border-warning/40 bg-warning-tint p-4 text-sm text-warning shadow-card"
    >
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Segera buat backup Vault</p>
        <p className="mt-0.5">{backupReminderText(reminder)}</p>
        <p className="mt-1">
          Jangan hapus <strong>“Cookie dan data situs”</strong> di Chrome — itu ikut menghapus Vault
          lokal di HP ini.
        </p>
        <p className="mt-1">
          Di desktop, pakai <strong>Download backup</strong> lalu simpan file-nya ke Google Drive
          atau OneDrive.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={onExport} disabled={exporting}>
            {exporting ? <Loader2 className="animate-spin" /> : <Share2 />}
            Export backup sekarang
          </Button>
          <Button size="sm" variant="subtle" onClick={onDownload} disabled={exporting}>
            {exporting ? <Loader2 className="animate-spin" /> : <Download />}
            Download backup
          </Button>
        </div>
      </div>
    </div>
  );
}
