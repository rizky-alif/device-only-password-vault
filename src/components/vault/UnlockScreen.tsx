import { Loader2, LockKeyhole } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { WrongPasswordError } from "@/lib/vault/crypto";
import { useVault } from "@/lib/vault/store";

import { ConfirmDialog } from "./ConfirmDialog";
import { RestoreBackupDialog } from "./RestoreBackupDialog";
import { AppLogo, PasswordInput } from "./shared";

export function UnlockScreen() {
  const { unlock, lockReason, wipe } = useVault();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [wipeOpen, setWipeOpen] = useState(false);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5 py-10 pt-safe">
      <div className="animate-rise flex flex-col items-center text-center">
        <AppLogo size="lg" />
        <h1 className="mt-5 text-2xl font-bold tracking-tight">My Password Vault</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {lockReason === "inactivity"
            ? "Locked automatically after inactivity."
            : "Enter your Master Password to unlock."}
        </p>
      </div>

      <form
        className="mt-8 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!pw || busy) return;
          setBusy(true);
          setError(null);
          try {
            await unlock(pw);
          } catch (err) {
            setError(
              err instanceof WrongPasswordError
                ? "Incorrect Master Password. Please try again."
                : err instanceof Error
                  ? err.message
                  : "Could not unlock the vault",
            );
            setBusy(false);
            setPw("");
          }
        }}
      >
        <Label htmlFor="unlock-pw" className="sr-only">
          Master Password
        </Label>
        <PasswordInput
          id="unlock-pw"
          autoFocus
          placeholder="Master Password"
          value={pw}
          onChange={(e) => {
            setPw(e.target.value);
            setError(null);
          }}
          aria-invalid={Boolean(error)}
          className="h-12"
        />
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={!pw || busy}>
          {busy ? <Loader2 className="animate-spin" /> : <LockKeyhole />}
          {busy ? "Unlocking…" : "Unlock"}
        </Button>
      </form>

      <Button variant="link" className="mt-4 text-muted-foreground" onClick={() => setForgotOpen(true)}>
        Forgot Master Password?
      </Button>

      <Dialog open={forgotOpen} onOpenChange={setForgotOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Forgot your Master Password?</DialogTitle>
            <DialogDescription>
              Your Master Password is never stored, so it cannot be recovered or reset. You can restore an
              encrypted backup (you will need that backup's password), or erase this vault and start over.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Button
              variant="subtle"
              onClick={() => {
                setForgotOpen(false);
                setRestoreOpen(true);
              }}
            >
              Restore from backup
            </Button>
            <Button
              variant="destructive-soft"
              onClick={() => {
                setForgotOpen(false);
                setWipeOpen(true);
              }}
            >
              Erase vault and start over
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <RestoreBackupDialog open={restoreOpen} onOpenChange={setRestoreOpen} replacesExisting />
      <ConfirmDialog
        open={wipeOpen}
        onOpenChange={setWipeOpen}
        title="Erase entire vault?"
        description={<p>All saved accounts on this device will be permanently deleted. This cannot be undone.</p>}
        confirmLabel="Erase vault"
        requireText="DELETE"
        onConfirm={wipe}
      />
    </main>
  );
}
