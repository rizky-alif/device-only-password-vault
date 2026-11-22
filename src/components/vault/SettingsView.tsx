import {
  AlertTriangle,
  Download,
  HardDrive,
  Info,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Timer,
  Trash2,
  Upload,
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
import { WrongPasswordError } from "@/lib/vault/crypto";
import { useVault } from "@/lib/vault/store";
import { MIN_MASTER_PASSWORD_LENGTH } from "@/lib/vault/vault";

import { ConfirmDialog } from "./ConfirmDialog";
import { QuickUnlockSettings } from "./QuickUnlockSettings";
import { RestoreBackupDialog } from "./RestoreBackupDialog";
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
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl border-border bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change Master Password</DialogTitle>
          <DialogDescription>Older backups keep the Master Password they were made with.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!valid) return;
            setBusy(true);
            setError(null);
            try {
              await changePassword(current, next);
              toast.success("Master Password changed");
              close(false);
            } catch (err) {
              setError(err instanceof WrongPasswordError ? "Current Master Password is incorrect." : err instanceof Error ? err.message : "Could not change password");
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="cp-cur">Current Master Password</Label>
            <PasswordInput id="cp-cur" noAutofill value={current} onChange={(e) => setCurrent(e.target.value)} />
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
          <Button type="submit" className="w-full" disabled={!valid || busy}>
            {busy && <Loader2 className="animate-spin" />}
            {busy ? "Re-encrypting key…" : "Change password"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function useStorageInfo() {
  const [info, setInfo] = useState<{ persisted: boolean | null; usage?: number | undefined; quota?: number | undefined }>({ persisted: null });
  useEffect(() => {
    (async () => {
      try {
        const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
        const est = navigator.storage?.estimate ? await navigator.storage.estimate() : {};
        setInfo({ persisted, usage: est.usage, quota: est.quota });
      } catch {
        /* ignore */
      }
    })();
  }, []);
  return info;
}

const mb = (n?: number) => (n === undefined ? "?" : `${(n / 1024 / 1024).toFixed(1)} MB`);

export function SettingsView() {
  const { meta, accounts, setAutoLock, exportBackup, lock, wipe } = useVault();
  const [cpOpen, setCpOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [wipeOpen, setWipeOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const storage = useStorageInfo();

  const onExport = async () => {
    setExporting(true);
    try {
      const backup = await exportBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = `my-password-vault-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
      toast.success("Encrypted backup downloaded", { description: "Keep the file somewhere safe." });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeading title="Settings" />

      <Panel>
        <PanelTitle>Security</PanelTitle>
        <Row icon={KeyRound} title="Master Password" text="Change the password used to unlock your vault.">
          <Button variant="subtle" onClick={() => setCpOpen(true)}>Change</Button>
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

      <Panel>
        <PanelTitle>Backup</PanelTitle>
        <div className="mb-3 flex gap-2.5 rounded-xl border border-warning/30 bg-warning-tint p-3 text-sm text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Backups stay encrypted with your current Master Password. Store them in a safe place (for example
            a private cloud drive or USB stick) — you will need that password to restore.
          </p>
        </div>
        <Row icon={Download} title="Export encrypted backup" text={`${accounts.length} account(s), no plaintext passwords.`}>
          <Button variant="subtle" onClick={onExport} disabled={exporting}>
            {exporting ? <Loader2 className="animate-spin" /> : <Download />} Export
          </Button>
        </Row>
        <Row icon={Upload} title="Import backup" text="Replaces all accounts on this device after verification.">
          <Button variant="subtle" onClick={() => setRestoreOpen(true)}>
            <Upload /> Import
          </Button>
        </Row>
      </Panel>

      <Panel>
        <PanelTitle>Storage</PanelTitle>
        <Row
          icon={HardDrive}
          title="Stored on this device only"
          text={
            <>
              Data is kept in this browser and does not sync to other devices. Clearing browser data,
              uninstalling the browser, or losing your phone deletes it permanently unless you have a backup.
              <span className="mt-1.5 block text-xs">
                Protected from automatic cleanup: {storage.persisted === null ? "unknown" : storage.persisted ? "yes" : "no (browser decides)"} · Used {mb(storage.usage)} of {mb(storage.quota)}
              </span>
            </>
          }
        />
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
