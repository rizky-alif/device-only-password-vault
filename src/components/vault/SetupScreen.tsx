import { AlertTriangle, Loader2, Lock, Upload, WifiOff } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useVault } from "@/lib/vault/store";
import { MIN_MASTER_PASSWORD_LENGTH } from "@/lib/vault/vault";

import { RestoreBackupDialog } from "./RestoreBackupDialog";
import { AppLogo, PasswordInput, StrengthMeter } from "./shared";

export function SetupScreen() {
  const { setup } = useVault();
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);

  const tooShort = pw.length > 0 && pw.length < MIN_MASTER_PASSWORD_LENGTH;
  const mismatch = confirm.length > 0 && pw !== confirm;
  const canSubmit = pw.length >= MIN_MASTER_PASSWORD_LENGTH && pw === confirm && ack && !busy;
  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      await setup(pw);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the vault");
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10 pt-safe">
      <div className="animate-rise">
        <AppLogo size="lg" />
        <h1 className="mt-6 text-3xl font-bold tracking-tight">Welcome to My Password Vault</h1>
        <p className="mt-2 text-muted-foreground">
          Your passwords are encrypted and stored only on this device. Nothing is sent to any server.
        </p>

        <ul className="mt-5 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
          <li className="flex items-center gap-2 rounded-xl bg-card p-3">
            <Lock className="h-4 w-4 text-primary-soft" /> AES-256 + Argon2id
          </li>
          <li className="flex items-center gap-2 rounded-xl bg-card p-3">
            <WifiOff className="h-4 w-4 text-primary-soft" /> Works offline
          </li>
        </ul>

        {/* Not a <form>: no login/signup form for password managers. */}
        <div
          className="mt-7 space-y-4"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submit();
            }
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="mp">Create Master Password</Label>
            <PasswordInput id="mp" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} />
            <StrengthMeter password={pw} showTips />
            {tooShort && (
              <p className="text-xs text-destructive">Use at least {MIN_MASTER_PASSWORD_LENGTH} characters.</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mp2">Confirm Master Password</Label>
            <PasswordInput id="mp2" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            {mismatch && <p className="text-xs text-destructive">Passwords do not match.</p>}
          </div>

          <div className="rounded-xl border border-warning/30 bg-warning-tint p-3.5">
            <div className="flex gap-2.5 text-sm text-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                Your Master Password <strong>cannot be recovered</strong>. If you forget it, your data is lost
                unless you have a backup and remember the backup's password.
              </p>
            </div>
            <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-sm">
              <Checkbox checked={ack} onCheckedChange={(v) => setAck(v === true)} className="mt-0.5" />
              <span>I understand and will remember my Master Password.</span>
            </label>
          </div>

          {error && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}

          <Button
            type="button"
            size="lg"
            className="w-full"
            disabled={!canSubmit}
            onClick={() => void submit()}
          >
            {busy && <Loader2 className="animate-spin" />}
            {busy ? "Creating secure vault…" : "Create Vault"}
          </Button>
        </div>

        <Button variant="ghost" className="mt-3 w-full text-muted-foreground" onClick={() => setRestoreOpen(true)}>
          <Upload /> Restore from an existing backup
        </Button>
      </div>
      <RestoreBackupDialog open={restoreOpen} onOpenChange={setRestoreOpen} replacesExisting={false} />
    </main>
  );
}
