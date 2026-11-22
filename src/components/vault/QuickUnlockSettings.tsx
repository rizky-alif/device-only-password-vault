import { Fingerprint, Loader2, ShieldAlert, SquareAsterisk } from "lucide-react";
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
import { WrongPasswordError } from "@/lib/vault/crypto";
import { isValidPin, MAX_PIN_ATTEMPTS, verifyMasterPassword } from "@/lib/vault/quick";
import { useVault } from "@/lib/vault/store";
import {
  BiometricError,
  biometricSupport,
  evaluatePrf,
  forgetCredential,
  registerBiometric,
  type BiometricSupport,
} from "@/lib/vault/webauthn";

import { ConfirmDialog } from "./ConfirmDialog";
import { PinInput } from "./PinInput";
import { Panel, PanelTitle, PasswordInput } from "./shared";

const errText = (e: unknown, fallback: string) =>
  e instanceof WrongPasswordError ? "Incorrect Master Password." : e instanceof Error ? e.message : fallback;

function SettingRow({ icon: Icon, title, text, children }: { icon: React.ComponentType<{ className?: string }>; title: string; text: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b border-border py-4 first:pt-1 last:border-b-0 last:pb-1 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 gap-3">
        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary-soft" />
        <div className="min-w-0">
          <p className="font-medium">{title}</p>
          <div className="mt-0.5 text-sm text-muted-foreground">{text}</div>
        </div>
      </div>
      {children && <div className="flex shrink-0 gap-2 sm:ml-4">{children}</div>}
    </div>
  );
}

function DialogShell({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description: string; children: ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl border-border bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function PinDialog({ open, onOpenChange, replacing }: { open: boolean; onOpenChange: (o: boolean) => void; replacing: boolean }) {
  const { setPin: savePin } = useVault();
  const [master, setMaster] = useState("");
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mismatch = confirm.length === 6 && pin !== confirm;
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

  return (
    <DialogShell
      open={open}
      onOpenChange={close}
      title={replacing ? "Change PIN" : "Set up PIN"}
      description="Your Master Password is needed to create a PIN for this device."
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="pin-master">Master Password</Label>
          <PasswordInput id="pin-master" noAutofill value={master} onChange={(e) => setMaster(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{replacing ? "New 6-digit PIN" : "6-digit PIN"}</p>
          <PinInput label="PIN" value={pin} onChange={setPin} disabled={busy} />
        </div>
        <div className="space-y-1.5">
          <p className="text-sm font-medium">Confirm PIN</p>
          <PinInput label="Confirm PIN" value={confirm} onChange={setConfirm} disabled={busy} invalid={mismatch} />
          {mismatch && <p className="text-center text-xs text-destructive">PINs do not match.</p>}
        </div>
        {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
        <Button
          type="button"
          className="w-full"
          disabled={!valid || busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await savePin(master, pin);
              toast.success(replacing ? "PIN changed" : "PIN unlock turned on");
              close(false);
            } catch (e) {
              setError(errText(e, "Could not save PIN"));
              setBusy(false);
            }
          }}
        >
          {busy && <Loader2 className="animate-spin" />}
          {busy ? "Encrypting…" : "Save PIN"}
        </Button>
      </div>
    </DialogShell>
  );
}

type BioStep = "password" | "register" | "confirm";

function BiometricDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { setBiometric } = useVault();
  const [step, setStep] = useState<BioStep>("password");
  const [master, setMaster] = useState("");
  const [cred, setCred] = useState<{ credentialId: string; prfSalt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = (o: boolean, done = false) => {
    if (!o) {
      if (cred && !done) forgetCredential(cred.credentialId);
      setStep("password");
      setMaster("");
      setCred(null);
      setError(null);
      setBusy(false);
    }
    onOpenChange(o);
  };

  const finish = async (c: { credentialId: string; prfSalt: string }, prf: Uint8Array<ArrayBuffer>) => {
    try {
      await setBiometric(master, c, prf);
    } finally {
      prf.fill(0);
    }
    toast.success("Biometric unlock turned on");
    close(false, true);
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errText(e, "Biometric setup failed"));
      if (e instanceof BiometricError && e.kind === "unsupported") setCred(null);
      setBusy(false);
    }
  };

  return (
    <DialogShell
      open={open}
      onOpenChange={(o) => close(o)}
      title="Turn on biometric unlock"
      description="Use your fingerprint, Face Unlock or screen lock to open the vault on this device."
    >
      <div className="space-y-4">
        {step === "password" && (
          <div className="space-y-1.5">
            <Label htmlFor="bio-master">Master Password</Label>
            <PasswordInput
              id="bio-master"
              noAutofill
              value={master}
              onChange={(e) => setMaster(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && master && !busy) {
                  e.preventDefault();
                  void run(async () => {
                    await verifyMasterPassword(master);
                    setStep("register");
                    setBusy(false);
                  });
                }
              }}
            />
          </div>
        )}
        {step === "register" && (
          <p className="text-sm text-muted-foreground">
            Your device will ask you to confirm with biometrics. If it asks where to save a passkey, choose this
            device.
          </p>
        )}
        {step === "confirm" && (
          <p className="text-sm text-muted-foreground">One more check to create the unlock key.</p>
        )}
        {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
        <Button
          type="button"
          className="w-full"
          disabled={busy || (step === "password" && !master)}
          onClick={() =>
            run(async () => {
              if (step === "password") {
                await verifyMasterPassword(master);
                setStep("register");
                setBusy(false);
              } else if (step === "register") {
                const r = await registerBiometric();
                const c = { credentialId: r.credentialId, prfSalt: r.prfSalt };
                setCred(c);
                if (r.prfOutput) await finish(c, r.prfOutput);
                else {
                  setStep("confirm");
                  setBusy(false);
                }
              } else if (cred) {
                await finish(cred, await evaluatePrf(cred.credentialId, cred.prfSalt));
              }
            })
          }
        >
          {busy ? <Loader2 className="animate-spin" /> : step !== "password" && <Fingerprint />}
          {step === "password" ? (busy ? "Checking…" : "Continue") : step === "register" ? "Set up biometrics" : "Confirm with biometrics"}
        </Button>
      </div>
    </DialogShell>
  );
}

export function QuickUnlockSettings() {
  const { quick, removePin, removeBiometric } = useVault();
  const [support, setSupport] = useState<BiometricSupport | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [bioOpen, setBioOpen] = useState(false);
  const [confirmOff, setConfirmOff] = useState<null | "pin" | "bio">(null);

  useEffect(() => {
    void biometricSupport().then(setSupport);
  }, []);

  const bioText =
    quick.biometricEnabled
      ? "On. Falls back to your PIN or Master Password if biometrics fail."
      : support === "unavailable"
        ? "Not supported on this device or browser."
        : support === "embedded"
          ? "Open the app in its own tab or the installed app to set this up."
          : "Fingerprint, Face Unlock or screen lock on this device.";

  return (
    <Panel>
      <PanelTitle>Quick unlock</PanelTitle>
      <SettingRow
        icon={SquareAsterisk}
        title="6-digit PIN"
        text={
          quick.pinEnabled
            ? quick.pinLocked
              ? "Locked after too many wrong attempts — unlock once with your Master Password."
              : `On. After ${MAX_PIN_ATTEMPTS} wrong attempts your Master Password is required.`
            : "A faster way to unlock on this device."
        }
      >
        {quick.pinEnabled ? (
          <>
            <Button variant="subtle" onClick={() => setPinOpen(true)}>Change</Button>
            <Button variant="ghost" onClick={() => setConfirmOff("pin")}>Turn off</Button>
          </>
        ) : (
          <Button variant="subtle" onClick={() => setPinOpen(true)}>Set up</Button>
        )}
      </SettingRow>
      <SettingRow icon={Fingerprint} title="Biometrics / Face Unlock" text={bioText}>
        {quick.biometricEnabled ? (
          <Button variant="ghost" onClick={() => setConfirmOff("bio")}>Turn off</Button>
        ) : (
          <Button variant="subtle" disabled={support !== "available"} onClick={() => setBioOpen(true)}>
            Turn on
          </Button>
        )}
      </SettingRow>
      <div className="mt-3 flex gap-2.5 rounded-xl bg-muted p-3 text-xs text-muted-foreground">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-primary-soft" />
        <p>
          Quick unlock works only on this device and is never included in backups. Your Master Password is still
          needed on a new device, after clearing browser data, and to restore a backup.
        </p>
      </div>

      <PinDialog open={pinOpen} onOpenChange={setPinOpen} replacing={quick.pinEnabled} />
      <BiometricDialog open={bioOpen} onOpenChange={setBioOpen} />
      <ConfirmDialog
        open={confirmOff !== null}
        onOpenChange={(o) => !o && setConfirmOff(null)}
        title={confirmOff === "pin" ? "Turn off PIN unlock?" : "Turn off biometric unlock?"}
        description={<p>You can turn it on again later with your Master Password.</p>}
        confirmLabel="Turn off"
        onConfirm={async () => {
          if (confirmOff === "pin") await removePin();
          else await removeBiometric();
          toast.success(confirmOff === "pin" ? "PIN unlock turned off" : "Biometric unlock turned off");
        }}
      />
    </Panel>
  );
}
