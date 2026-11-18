import { AlertTriangle, Loader2 } from "lucide-react";

import { useVault, VaultProvider } from "@/lib/vault/store";

import { AppShell } from "./AppShell";
import { SetupScreen } from "./SetupScreen";
import { UnlockScreen } from "./UnlockScreen";

function Gate() {
  const { status, error } = useVault();
  if (status === "loading") return <VaultSplash />;
  if (status === "error") {
    return (
      <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-3 px-6 text-center">
        <AlertTriangle className="h-8 w-8 text-destructive" />
        <h1 className="text-xl font-bold">Storage unavailable</h1>
        <p className="text-sm text-muted-foreground">
          {error} Private browsing modes may block local storage. Open the app in a normal browser window.
        </p>
      </main>
    );
  }
  if (status === "setup") return <SetupScreen />;
  if (status === "locked") return <UnlockScreen />;
  return <AppShell />;
}

export function VaultSplash() {
  return (
    <main className="flex min-h-dvh items-center justify-center" aria-busy="true">
      <Loader2 className="h-6 w-6 animate-spin text-primary-soft" aria-label="Loading" />
    </main>
  );
}

export default function VaultApp() {
  return (
    <VaultProvider>
      <Gate />
    </VaultProvider>
  );
}
