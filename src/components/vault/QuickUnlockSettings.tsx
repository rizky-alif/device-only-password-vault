import { Loader2, ShieldAlert, SquareAsterisk } from "lucide-react";
import { useState, type ReactNode } from "react";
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
import { isValidPin, MAX_PIN_ATTEMPTS } from "@/lib/vault/quick";
import { useVault } from "@/lib/vault/store";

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
          <PasswordInput id="pin-master" value={master} onChange={(e) => setMaster(e.target.value)} />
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

export function QuickUnlockSettings() {
  const { quick, removePin } = useVault();
  const [pinOpen, setPinOpen] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);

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
            <Button variant="ghost" onClick={() => setConfirmOff(true)}>Turn off</Button>
          </>
        ) : (
          <Button variant="subtle" onClick={() => setPinOpen(true)}>Set up</Button>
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
      <ConfirmDialog
        open={confirmOff}
        onOpenChange={(o) => !o && setConfirmOff(false)}
        title="Turn off PIN unlock?"
        description={<p>You can turn it on again later with your Master Password.</p>}
        confirmLabel="Turn off"
        onConfirm={async () => {
          await removePin();
          toast.success("PIN unlock turned off");
        }}
      />
    </Panel>
  );
}
