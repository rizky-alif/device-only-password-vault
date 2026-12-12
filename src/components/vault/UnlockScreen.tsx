import { Fingerprint, KeyRound, Loader2, LockKeyhole } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { QuickUnlockBrokenError, WrongPasswordError } from "@/lib/vault/crypto";
import { IncorrectPinError, isValidPin, PinLockedError } from "@/lib/vault/quick";
import { useVault } from "@/lib/vault/store";
import { BiometricError } from "@/lib/vault/webauthn";

import { ConfirmDialog } from "./ConfirmDialog";
import { PinInput } from "./PinInput";
import { RestoreBackupDialog } from "./RestoreBackupDialog";
import { AppLogo, PasswordInput } from "./shared";

type Mode = "pin" | "password";

export function UnlockScreen() {
  const { unlock, unlockWithPin, unlockWithBiometric, quick, lockReason, wipe } = useVault();
  const pinUsable = quick.pinEnabled && !quick.pinLocked;
  const [mode, setMode] = useState<Mode>(pinUsable ? "pin" : "password");
  const [pw, setPw] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState<null | "password" | "pin" | "bio">(null);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetPinOpen, setResetPinOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [wipeOpen, setWipeOpen] = useState(false);
  const autoTried = useRef(false);

  useEffect(() => {
    if (!pinUsable && mode === "pin") setMode("password");
  }, [pinUsable, mode]);

  const tryBiometric = useCallback(
    async (silent: boolean) => {
      if (busy) return;
      setBusy("bio");
      if (!silent) setError(null);
      try {
        await unlockWithBiometric();
      } catch (e) {
        setBusy(null);
        // Automatic fallback: stay on PIN / Master Password.
        if (silent && e instanceof BiometricError) return;
        if (e instanceof BiometricError && e.kind === "cancelled") {
          setError(pinUsable ? "Biometrics cancelled. Enter your PIN instead." : "Biometrics cancelled. Use your Master Password.");
        } else {
          setError(e instanceof Error ? e.message : "Biometric unlock failed.");
        }
      }
    },
    [busy, unlockWithBiometric, pinUsable],
  );

  // Offer biometrics right away when the app is opened (not after a manual lock).
  useEffect(() => {
    if (autoTried.current || !quick.biometricEnabled || lockReason === "manual") return;
    if (document.visibilityState !== "visible") return;
    autoTried.current = true;
    void tryBiometric(true);
  }, [quick.biometricEnabled, lockReason, tryBiometric]);

  const submitPin = async (value: string) => {
    if (!isValidPin(value) || busy) return;
    setBusy("pin");
    setError(null);
    try {
      await unlockWithPin(value);
    } catch (e) {
      setBusy(null);
      setPin("");
      setShake((n) => n + 1);
      if (e instanceof IncorrectPinError) {
        setError(`Incorrect PIN. ${e.attemptsLeft} attempt${e.attemptsLeft === 1 ? "" : "s"} left.`);
      } else if (e instanceof PinLockedError) {
        setMode("password");
        setError("Too many incorrect PIN attempts. Unlock with your Master Password to use your PIN again.");
      } else if (e instanceof QuickUnlockBrokenError) {
        setMode("password");
        setError(e.message);
      } else {
        setError(e instanceof Error ? e.message : "Could not unlock the vault");
      }
    }
  };

  const submitPassword = async () => {
    if (!pw || busy) return;
    setBusy("password");
    setError(null);
    const value = pw;
    // Clear the field before the screen changes so nothing offers to "save" it.
    setPw("");
    try {
      await unlock(value);
    } catch (err) {
      setError(
        err instanceof WrongPasswordError
          ? "Incorrect Master Password. Please try again."
          : err instanceof Error
            ? err.message
            : "Could not unlock the vault",
      );
      setBusy(null);
    }
  };

  const subtitle =
    lockReason === "inactivity"
      ? "Locked automatically after inactivity."
      : mode === "pin"
        ? "Enter your 6-digit PIN to unlock."
        : "Enter your Master Password to unlock.";

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5 py-10 pt-safe">
      <div className="animate-rise flex flex-col items-center text-center">
        <AppLogo size="lg" />
        <h1 className="mt-5 text-2xl font-bold tracking-tight">My Password Vault</h1>
        <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
      </div>

      {/* Deliberately not a <form>: no login form for password managers to latch onto. */}
      <div className="mt-8 space-y-3" role="group" aria-label="Unlock vault">
        {mode === "pin" ? (
          <>
            <div key={shake} className={shake ? "animate-shake" : undefined}>
              <PinInput
                label="6-digit PIN"
                autoFocus={!quick.biometricEnabled}
                value={pin}
                disabled={busy !== null}
                invalid={Boolean(error)}
                onChange={(v) => {
                  setPin(v);
                  if (v) setError(null);
                }}
                onComplete={submitPin}
              />
            </div>
            <p className="h-5 text-center text-xs text-muted-foreground" aria-live="polite">
              {busy === "pin" && (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking PIN…
                </span>
              )}
            </p>
          </>
        ) : (
          <>
            <Label htmlFor="unlock-pw" className="sr-only">
              Master Password
            </Label>
            <PasswordInput
              id="unlock-pw"
              autoFocus={!quick.biometricEnabled}
              placeholder="Master Password"
              value={pw}
              onChange={(e) => {
                setPw(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void submitPassword();
                }
              }}
              aria-invalid={Boolean(error)}
              className="h-12"
            />
          </>
        )}

        {error && (
          <p role="alert" className="text-center text-sm font-medium text-destructive">
            {error}
          </p>
        )}

        {mode === "password" && (
          <Button type="button" size="lg" className="w-full" disabled={!pw || busy !== null} onClick={submitPassword}>
            {busy === "password" ? <Loader2 className="animate-spin" /> : <LockKeyhole />}
            {busy === "password" ? "Unlocking…" : "Unlock"}
          </Button>
        )}

        {quick.biometricEnabled && (
          <Button
            type="button"
            size="lg"
            variant="subtle"
            className="w-full"
            disabled={busy !== null}
            onClick={() => tryBiometric(false)}
          >
            {busy === "bio" ? <Loader2 className="animate-spin" /> : <Fingerprint />}
            {busy === "bio" ? "Waiting for biometrics…" : "Unlock with biometrics"}
          </Button>
        )}
      </div>

      <div className="mt-4 flex flex-col items-center gap-1">
        {mode === "pin" ? (
          <>
            <Button variant="link" className="text-muted-foreground" onClick={() => { setMode("password"); setError(null); }}>
              <KeyRound /> Use Master Password
            </Button>
            <Button variant="link" className="text-muted-foreground" onClick={() => setResetPinOpen(true)}>
              Forgot PIN?
            </Button>
          </>
        ) : (
          <>
            {pinUsable && (
              <Button variant="link" className="text-muted-foreground" onClick={() => { setMode("pin"); setError(null); }}>
                Use PIN instead
              </Button>
            )}
            <Button variant="link" className="text-muted-foreground" onClick={() => setForgotOpen(true)}>
              Forgot Master Password?
            </Button>
          </>
        )}
      </div>

      <ResetPinDialog open={resetPinOpen} onOpenChange={setResetPinOpen} />

      <Dialog open={forgotOpen} onOpenChange={setForgotOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl border-border bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Forgot your Master Password?</DialogTitle>
            <DialogDescription>
              Your Master Password is never stored, so it cannot be recovered or reset — not even with your PIN
              or biometrics. You can restore an encrypted backup (you will need that backup's password), or erase
              this vault and start over.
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

function ResetPinDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { resetPin } = useVault();
  const [master, setMaster] = useState("");
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = Boolean(master) && isValidPin(pin) && pin === confirm;

  const close = (o: boolean) => {
    if (!o) {
      setMaster("");
      setPin("");
      setConfirm("");
      setError(null);
      setBusy(false);
    }
    onOpenChange(o);
  };

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      await resetPin(master, pin);
    } catch (e) {
      setBusy(false);
      setError(e instanceof WrongPasswordError ? "Incorrect Master Password." : e instanceof Error ? e.message : "Could not reset PIN");
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl border-border bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reset your PIN</DialogTitle>
          <DialogDescription>Confirm with your Master Password, then choose a new 6-digit PIN.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rp-master">Master Password</Label>
            <PasswordInput
              id="rp-master"
              value={master}
              onChange={(e) => setMaster(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">New PIN</p>
            <PinInput label="New PIN" value={pin} onChange={setPin} disabled={busy} />
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Confirm new PIN</p>
            <PinInput label="Confirm new PIN" value={confirm} onChange={setConfirm} disabled={busy} invalid={confirm.length === 6 && pin !== confirm} />
            {confirm.length === 6 && pin !== confirm && <p className="text-center text-xs text-destructive">PINs do not match.</p>}
          </div>
          {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
          <Button type="button" className="w-full" disabled={!valid || busy} onClick={submit}>
            {busy && <Loader2 className="animate-spin" />}
            {busy ? "Unlocking…" : "Reset PIN and unlock"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
