import {
  AlertTriangle,
  Download,
  HardDrive,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Share2,
  ShieldCheck,
  Timer,
  Trash2,
  Upload,
  WandSparkles,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  getAndroidBridge,
  isAutofillServiceEnabled,
  openAutofillSettings,
} from "@/lib/vault/autofill";
import { backupReminder, backupReminderText, formatBackupDate } from "@/lib/vault/backup";
import { WrongPasswordError } from "@/lib/vault/crypto";
import { getPersistentStorageStatus, requestPersistentStorage } from "@/lib/vault/db";
import { useVault } from "@/lib/vault/store";
import { MIN_MASTER_PASSWORD_LENGTH } from "@/lib/vault/vault";

import { useBackupExport } from "./BackupReminder";
import { ConfirmDialog } from "./ConfirmDialog";
import { QuickUnlockSettings } from "./QuickUnlockSettings";
import { RestoreBackupDialog } from "./RestoreBackupDialog";
import type { Navigate } from "./nav";
import { PageHeading, Panel, PanelTitle, PasswordInput, StrengthMeter } from "./shared";

export const APP_VERSION = "1.0.0";
const AUTO_LOCK_OPTIONS = [1, 2, 5, 10, 15, 30];

function Row({ icon: Icon, title, text, children }: { icon: React.ComponentType<{ className?: string }>; title: string; text?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b border-border py-4 first:pt-1 last:border-b-0 last:pb-1 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 gap-3">
        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary-soft" />
        <div className="min-w-0">
          <p className="font-medium">{title}</p>
          {text && <div className="mt-0.5 text-sm text-muted-foreground">{text}</div>}
        </div>
      </div>
      {children && <div className="shrink-0 sm:ml-4">{children}</div>}
    </div>
  );
}

function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { changePassword } = useVault();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = current && next.length >= MIN_MASTER_PASSWORD_LENGTH && next === confirm;
  const close = (o: boolean) => {
    if (!o) {
      setCurrent("");
      setNext("");
      setConfirm("");
      setError(null);
    }
    onOpenChange(o);
  };
  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await changePassword(current, next);
      toast.success("Master Password changed");
      close(false);
    } catch (err) {
      setError(
        err instanceof WrongPasswordError
          ? "Current Master Password is incorrect."
          : err instanceof Error
            ? err.message
            : "Could not change password",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl border-border bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change Master Password</DialogTitle>
          <DialogDescription>Older backups keep the Master Password they were made with.</DialogDescription>
        </DialogHeader>
        {/* Not a <form>: no credential form for password managers. */}
        <div
          className="space-y-3"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submit();
            }
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="cp-cur">Current Master Password</Label>
            <PasswordInput id="cp-cur" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cp-new">New Master Password</Label>
            <PasswordInput id="cp-new" value={next} onChange={(e) => setNext(e.target.value)} />
            <StrengthMeter password={next} showTips />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cp-conf">Confirm new Master Password</Label>
            <PasswordInput id="cp-conf" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            {confirm && next !== confirm && <p className="text-xs text-destructive">Passwords do not match.</p>}
          </div>
          {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
          <Button
            type="button"
            className="w-full"
            disabled={!valid || busy}
            onClick={() => void submit()}
          >
            {busy && <Loader2 className="animate-spin" />}
            {busy ? "Re-encrypting key…" : "Change password"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function useStorageInfo() {
  const [info, setInfo] = useState<{
    status: "persisted" | "not-persisted" | "unsupported" | null;
    usage?: number | undefined;
    quota?: number | undefined;
  }>({ status: null });
  const refresh = async () => {
    const status = await getPersistentStorageStatus();
    let usage: number | undefined;
    let quota: number | undefined;
    try {
      const est = navigator.storage?.estimate ? await navigator.storage.estimate() : {};
      usage = est.usage;
      quota = est.quota;
    } catch {
      /* estimate is optional */
    }
    setInfo({ status, usage, quota });
  };
  useEffect(() => {
    void refresh();
  }, []);
  const requestProtection = async () => {
    const status = await requestPersistentStorage();
    await refresh();
    if (status === "persisted") {
      toast.success("Penyimpanan terlindungi", {
        description: "Browser tidak akan menghapus Vault otomatis saat penyimpanan penuh.",
      });
    } else if (status === "not-persisted") {
      toast.info("Belum terlindungi", {
        description:
          "Browser belum mengizinkan. Tetap buat backup file secara rutin ya, itu perlindungan utamanya.",
      });
    } else {
      toast.info("Tidak didukung di browser ini", {
        description: "Backup file rutin adalah perlindungan utamanya.",
      });
    }
  };
  return { ...info, requestProtection };
}

const mb = (n?: number) => (n === undefined ? "?" : `${(n / 1024 / 1024).toFixed(1)} MB`);

/**
 * Android autofill ("isi otomatis") settings. Only rendered inside the
 * Android app (native bridge present); the PWA/browser never sees it.
 * Status is re-checked on mount and whenever the app regains focus, so
 * returning from the system settings shows the fresh state.
 */
function AutofillSettingsPanel() {
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    const refresh = () => setEnabled(isAutofillServiceEnabled());
    refresh();
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  if (!getAndroidBridge()) return null;

  return (
    <Panel>
      <PanelTitle>Isi otomatis</PanelTitle>
      <Row
        icon={WandSparkles}
        title={
          enabled === null
            ? "Memeriksa status isi otomatis…"
            : enabled
              ? "Isi otomatis aktif"
              : "Isi otomatis belum aktif"
        }
        text={
          <>
            My Brankas bisa mengisi username dan password di aplikasi dan situs lain. Setiap
            kali mengisi, PIN tetap diminta dulu, dan hanya akun yang cocok dengan aplikasi/situs
            itu yang ditawarkan — akun kategori PIN tidak pernah ditawarkan.
          </>
        }
      >
        <Button variant="subtle" onClick={() => openAutofillSettings()}>
          Buka pengaturan isi otomatis
        </Button>
      </Row>
      {!enabled && (
        <div className="pt-3 text-sm text-muted-foreground">
          <p className="font-medium text-foreground">Cara mengaktifkan (Samsung One UI):</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>Buka Pengaturan HP.</li>
            <li>
              Ketuk kolom pencarian di atas, lalu ketik “Isi otomatis”.
            </li>
            <li>
              Pilih “Layanan isi otomatis” (di sebagian HP ada di Pengaturan → Manajemen umum →
              Bahasa dan masukan → Layanan isi otomatis).
            </li>
            <li>Pilih My Brankas, lalu setujui peringatannya.</li>
          </ol>
          <p className="mt-2">
            Tombol di atas membuka pengaturan itu langsung. Setelah aktif, ketuk kolom
            username/password di aplikasi atau situs lain, lalu pilih akun dari My Brankas dan
            masukkan PIN.
          </p>
        </div>
      )}
    </Panel>
  );
}

export function SettingsView({ navigate }: { navigate?: Navigate }) {
  const { meta, accounts, setAutoLock, backupState, lock, wipe } = useVault();
  const [cpOpen, setCpOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [wipeOpen, setWipeOpen] = useState(false);
  const storage = useStorageInfo();
  const { exporting, onExport, onDownload } = useBackupExport();
  const reminder = backupReminder(backupState);

  return (
    <div className="space-y-5">
      <PageHeading title="Settings" />

      <Panel>
        <PanelTitle>Security</PanelTitle>
        <Row icon={KeyRound} title="Master Password" text="Change the password used to unlock your vault.">
          <Button variant="subtle" onClick={() => setCpOpen(true)}>Change</Button>
        </Row>
        <Row
          icon={ShieldCheck}
          title="Audit keamanan"
          text="Cek password lemah, yang dipakai berulang, dan yang sudah lama tidak diganti. Dicek lokal di perangkat ini."
        >
          <Button variant="subtle" onClick={() => navigate?.({ name: "audit" })}>Lihat audit</Button>
        </Row>
        <Row icon={Timer} title="Auto-lock" text="Lock the vault after this much inactivity.">
          <Select
            value={String(meta?.autoLockMinutes ?? 5)}
            onValueChange={async (v) => {
              await setAutoLock(Number(v));
              toast.success(`Auto-lock set to ${v} minute${v === "1" ? "" : "s"}`);
            }}
          >
            <SelectTrigger className="w-full sm:w-40" aria-label="Auto-lock timeout">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AUTO_LOCK_OPTIONS.map((m) => (
                <SelectItem key={m} value={String(m)}>
                  {m} minute{m === 1 ? "" : "s"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Row icon={Lock} title="Lock vault now" text="Clears decrypted data from the app.">
          <Button variant="subtle" onClick={() => lock("manual")}>Lock</Button>
        </Row>
      </Panel>

      <QuickUnlockSettings />

      <AutofillSettingsPanel />

      <Panel>
        <PanelTitle>Backup Vault</PanelTitle>
        <div className="mb-3 flex gap-2.5 rounded-xl border border-warning/30 bg-warning-tint p-3 text-sm text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1.5">
            <p>
              <strong>Jangan hapus “Cookie dan data situs” di Chrome.</strong> Itu ikut menghapus
              Vault lokal di HP ini, dan password yang belum di-backup tidak bisa dikembalikan.
            </p>
            <p>
              File backup tetap terenkripsi dengan Master Password kamu. Simpan file-nya di tempat
              aman terpisah dari HP/browser ini (misalnya Google Drive atau flashdisk). Master
              Password adalah kunci pemulihannya dan tidak bisa direset kalau lupa. Kalau disimpan
              lewat menu berbagi ke Drive, file-nya bisa berakhiran .txt — itu normal, tetap
              terenkripsi, dan Import menerimanya. Di desktop, pakai tombol Download backup lalu
              simpan file .json-nya ke Google Drive atau OneDrive — menu berbagi Windows tidak
              punya pilihan Drive.
            </p>
            {reminder && <p className="font-semibold">{backupReminderText(reminder)}</p>}
          </div>
        </div>
        <Row
          icon={Download}
          title="Export backup terenkripsi"
          text={
            <>
              {accounts.length} akun, tanpa password polos.{" "}
              {backupState.lastBackupAt
                ? `Backup terakhir: ${formatBackupDate(backupState.lastBackupAt)}.`
                : "Belum pernah backup."}
            </>
          }
        >
          <div className="flex flex-wrap gap-2">
            <Button variant="subtle" onClick={onExport} disabled={exporting}>
              {exporting ? <Loader2 className="animate-spin" /> : <Share2 />} Export backup
            </Button>
            <Button variant="subtle" onClick={onDownload} disabled={exporting}>
              {exporting ? <Loader2 className="animate-spin" /> : <Download />} Download backup
            </Button>
          </div>
        </Row>
        <Row icon={Upload} title="Import backup" text="Mengganti semua akun di perangkat ini setelah terverifikasi.">
          <Button variant="subtle" onClick={() => setRestoreOpen(true)}>
            <Upload /> Import
          </Button>
        </Row>
      </Panel>

      <Panel>
        <PanelTitle>Penyimpanan &amp; perlindungan</PanelTitle>
        <Row
          icon={HardDrive}
          title="Tersimpan di perangkat ini saja"
          text={
            <>
              Data Vault hanya ada di browser ini dan tidak sinkron ke perangkat lain. Menghapus
              data browser, menghapus browser, atau HP hilang akan menghapusnya permanen kalau
              kamu tidak punya file backup.
              <span className="mt-1.5 block text-xs">
                Terpakai {mb(storage.usage)} dari {mb(storage.quota)}
              </span>
            </>
          }
        />
        <Row
          icon={ShieldCheck}
          title={
            storage.status === null
              ? "Memeriksa perlindungan penyimpanan…"
              : storage.status === "persisted"
                ? "Penyimpanan terlindungi"
                : storage.status === "not-persisted"
                  ? "Belum terlindungi"
                  : "Tidak didukung di browser ini"
          }
          text={
            <>
              Perlindungan ini mencegah browser menghapus Vault otomatis saat penyimpanan penuh.
              Tapi perlindungan ini <strong>tidak</strong> bisa mencegah penghapusan manual:
              menghapus “Cookie dan data situs” di Chrome tetap menghapus Vault lokal. Karena itu
              file backup tetap wajib.
            </>
          }
        >
          {storage.status === "not-persisted" && (
            <Button variant="subtle" onClick={storage.requestProtection}>
              Minta perlindungan
            </Button>
          )}
        </Row>
      </Panel>

      <Panel className="border-destructive/40">
        <PanelTitle>Danger zone</PanelTitle>
        <Row icon={Trash2} title="Delete entire vault" text="Permanently erase every account and key from this device.">
          <Button variant="destructive-soft" onClick={() => setWipeOpen(true)}>Delete vault</Button>
        </Row>
      </Panel>

      <Panel>
        <PanelTitle>About</PanelTitle>
        <Row icon={ShieldCheck} title={`My Password Vault v${APP_VERSION}`} text="Local-first password manager. Your data never leaves this device." />
        <Row
          icon={Info}
          title="Encryption"
          text={
            <>
              AES-256-GCM with a random key per vault, protected by a key derived from your Master Password
              with Argon2id ({meta ? `${meta.kdf.memoryKiB / 1024} MiB, ${meta.kdf.iterations} passes` : "—"}).
              Every save uses a fresh random IV.
            </>
          }
        />
      </Panel>

      <ChangePasswordDialog open={cpOpen} onOpenChange={setCpOpen} />
      <RestoreBackupDialog open={restoreOpen} onOpenChange={setRestoreOpen} replacesExisting />
      <ConfirmDialog
        open={wipeOpen}
        onOpenChange={setWipeOpen}
        title="Delete entire vault?"
        description={
          <>
            <p>All {accounts.length} account(s) and your encryption keys will be erased from this device.</p>
            <p className="font-medium text-destructive">This cannot be undone. Export a backup first if you might need your data.</p>
          </>
        }
        confirmLabel="Delete everything"
        requireText="DELETE"
        onConfirm={async () => {
          await wipe();
          toast.success("Vault deleted");
        }}
      />
    </div>
  );
}
