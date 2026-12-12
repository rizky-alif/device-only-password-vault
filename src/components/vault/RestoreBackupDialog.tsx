import { AlertTriangle, FileUp, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { BACKUP_FILE_ACCEPT } from "@/lib/vault/backup";
import { WrongPasswordError } from "@/lib/vault/crypto";
import { useVault } from "@/lib/vault/store";
import type { BackupFile } from "@/lib/vault/types";
import { InvalidBackupError, parseBackup, verifyBackup, type UnlockedVault } from "@/lib/vault/vault";

import { PasswordInput } from "./shared";

type Step = "file" | "password" | "confirm";

export function RestoreBackupDialog({
  open,
  onOpenChange,
  replacesExisting,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  replacesExisting: boolean;
}) {
  const { restoreBackup } = useVault();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>("file");
  const [backup, setBackup] = useState<BackupFile | null>(null);
  const [fileName, setFileName] = useState("");
  const [password, setPassword] = useState("");
  const [verified, setVerified] = useState<UnlockedVault | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setStep("file");
    setBackup(null);
    setFileName("");
    setPassword("");
    setVerified(null);
    setError(null);
    setBusy(false);
  };

  const close = (o: boolean) => {
    if (!o) reset();
    onOpenChange(o);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.size > 50 * 1024 * 1024) {
      setError("This file is too large to be a vault backup.");
      return;
    }
    try {
      const parsed = parseBackup(await file.text());
      setBackup(parsed);
      setFileName(file.name);
      setStep("password");
    } catch (e) {
      setError(e instanceof InvalidBackupError ? e.message : "Could not read this file.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const onVerify = async () => {
    if (!backup) return;
    setBusy(true);
    setError(null);
    try {
      const v = await verifyBackup(backup, password);
      setPassword("");
      setVerified(v);
      setStep("confirm");
    } catch (e) {
      setError(
        e instanceof WrongPasswordError
          ? "Incorrect Master Password for this backup."
          : e instanceof Error
            ? e.message
            : "The backup could not be decrypted.",
      );
    } finally {
      setBusy(false);
    }
  };

  const onRestore = async () => {
    if (!backup || !verified) return;
    setBusy(true);
    try {
      await restoreBackup(backup, verified);
      toast.success(`Restored ${verified.accounts.length} account${verified.accounts.length === 1 ? "" : "s"}`);
      close(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Restore failed");
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl border-border bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Restore encrypted backup</DialogTitle>
          <DialogDescription>
            {step === "file" &&
              "Choose a backup file exported from My Password Vault. A .txt file saved via Drive share is normal — it is still encrypted."}
            {step === "password" && "Enter the Master Password that was used when this backup was made."}
            {step === "confirm" && "The backup was decrypted and verified successfully."}
          </DialogDescription>
        </DialogHeader>

        {step === "file" && (
          <div>
            <input
              ref={fileRef}
              type="file"
              accept={BACKUP_FILE_ACCEPT}
              className="sr-only"
              aria-label="Backup file"
              onChange={(e) => onFile(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-muted px-4 py-8 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
            >
              <FileUp className="h-6 w-6 text-primary-soft" />
              Select backup file (.json / .txt)
            </button>
          </div>
        )}

        {/* Password step is not a <form>: no credential form for managers. */}
        {step === "password" && (
          <div
            className="space-y-3"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void onVerify();
              }
            }}
          >
            <p className="truncate rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
              {fileName} · {backup?.records.length ?? 0} encrypted record(s)
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="restore-pw">Backup Master Password</Label>
              <PasswordInput
                id="restore-pw"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <Button
              type="button"
              className="w-full"
              disabled={!password || busy}
              onClick={() => void onVerify()}
            >
              {busy ? <Loader2 className="animate-spin" /> : null}
              {busy ? "Verifying…" : "Verify backup"}
            </Button>
          </div>
        )}

        {step === "confirm" && verified && (
          <div className="space-y-3">
            <p className="text-sm">
              Contains <span className="font-semibold">{verified.accounts.length}</span> account(s).
            </p>
            {replacesExisting && (
              <div className="flex gap-2 rounded-xl border border-warning/30 bg-warning-tint p-3 text-sm text-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  Restoring will permanently replace all accounts currently on this device. Your Master
                  Password will become the one used for this backup.
                </p>
              </div>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}

        {step === "confirm" && (
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => close(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant={replacesExisting ? "destructive" : "default"} onClick={onRestore} disabled={busy}>
              {busy ? "Restoring…" : replacesExisting ? "Replace and restore" : "Restore"}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
