import { AlertTriangle, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  cancelAutofill,
  matchAccounts,
  requestAutofillFill,
  type AutofillParams,
} from "@/lib/vault/autofill";
import { useVault } from "@/lib/vault/store";
import type { Account } from "@/lib/vault/types";

import { UnlockScreen } from "./UnlockScreen";
import { AccountAvatar, AppLogo, CategoryBadge } from "./shared";

// Android autofill ("isi otomatis") screen, opened by the native
// AutofillService with ?autofill=1&accountId=…&package=…&domain=….
// The vault must be unlocked first (PIN / Master Password, same attempt
// limits as normal), then only accounts that conservatively match the
// requesting app/site are offered — name + username/email, never the
// password. Tapping an account hands its credentials to native for that
// single fill; native then closes this activity.

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5 py-10 pt-safe">
      {children}
    </main>
  );
}

function Message({ title, text, onCancel }: { title: string; text: string; onCancel: () => void }) {
  return (
    <Shell>
      <div className="animate-rise flex flex-col items-center text-center">
        <AppLogo size="lg" />
        <h1 className="mt-5 text-2xl font-bold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{text}</p>
      </div>
      <Button type="button" variant="outline" size="lg" className="mt-8 w-full" onClick={onCancel}>
        Batal
      </Button>
    </Shell>
  );
}

export function AutofillScreen({ params }: { params: AutofillParams }) {
  const { status, error, accounts } = useVault();
  const [showList, setShowList] = useState(false);
  const [filling, setFilling] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [fillError, setFillError] = useState<string | null>(null);

  const targetLabel = params.webDomain ?? params.packageName ?? "aplikasi ini";
  const matches = useMemo(
    () =>
      status === "unlocked"
        ? matchAccounts(accounts, {
            ...(params.packageName ? { packageName: params.packageName } : {}),
            ...(params.webDomain ? { webDomain: params.webDomain } : {}),
          })
        : [],
    [status, accounts, params.packageName, params.webDomain],
  );
  // The account native pre-selected is only honoured when it really
  // matches the target; a non-matching accountId is ignored, never filled.
  const preselected = params.accountId ? matches.find((a) => a.id === params.accountId) : undefined;

  const cancel = () => {
    cancelAutofill();
    setCancelled(true);
  };

  const fill = (account: Account) => {
    setFillError(null);
    setFilling(true);
    if (!requestAutofillFill(account)) {
      setFilling(false);
      setFillError(
        "Isi otomatis tidak tersedia di sini. Buka dari aplikasi Android My Brankas, lalu coba lagi.",
      );
    }
    // On success native fills the fields and closes this activity; the
    // "Mengisi…" state below covers the moment in between.
  };

  if (cancelled) {
    return (
      <Shell>
        <div className="flex flex-col items-center text-center">
          <AppLogo size="lg" />
          <h1 className="mt-5 text-2xl font-bold tracking-tight">Dibatalkan</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Tidak ada yang diisi. Kamu bisa menutup layar ini.
          </p>
        </div>
      </Shell>
    );
  }

  if (status === "loading") {
    return (
      <Shell>
        <div className="flex flex-col items-center text-center" aria-busy="true">
          <Loader2 className="h-6 w-6 animate-spin text-primary-soft" aria-label="Memuat" />
          <p className="mt-3 text-sm text-muted-foreground">Menyiapkan isi otomatis…</p>
        </div>
        <Button type="button" variant="outline" size="lg" className="mt-8 w-full" onClick={cancel}>
          Batal
        </Button>
      </Shell>
    );
  }

  if (status === "error") {
    return (
      <Message
        title="Penyimpanan tidak tersedia"
        text={`${error ?? "Penyimpanan lokal tidak bisa dibuka."} Buka aplikasi My Brankas utama untuk memeriksa, lalu coba lagi.`}
        onCancel={cancel}
      />
    );
  }

  if (status === "setup") {
    return (
      <Message
        title="Brankas belum dibuat"
        text="Belum ada brankas di perangkat ini. Buka aplikasi My Brankas utama dulu untuk membuat brankas atau memulihkan backup, lalu coba isi otomatis lagi."
        onCancel={cancel}
      />
    );
  }

  if (status === "locked") {
    return <UnlockScreen contextTitle="Isi otomatis — masukkan PIN" onCancel={cancel} />;
  }

  if (filling) {
    return (
      <Shell>
        <div className="flex flex-col items-center text-center" aria-busy="true">
          <Loader2 className="h-6 w-6 animate-spin text-primary-soft" aria-label="Mengisi" />
          <h1 className="mt-4 text-xl font-bold tracking-tight">Mengisi…</h1>
        </div>
      </Shell>
    );
  }

  const identity = (a: Account) => a.username || a.email;

  return (
    <Shell>
      <div className="animate-rise flex flex-col items-center text-center">
        <AppLogo size="lg" />
        <p className="mt-4 rounded-full bg-primary-tint px-3 py-1 text-xs font-semibold text-primary-soft">
          Isi otomatis
        </p>
      </div>

      {fillError && (
        <p
          role="alert"
          className="mt-5 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {fillError}
        </p>
      )}

      {matches.length === 0 ? (
        <>
          <h1 className="mt-5 text-center text-xl font-bold tracking-tight">
            Tidak ada akun yang cocok untuk {targetLabel}
          </h1>
          <p className="mt-2 text-center text-sm text-muted-foreground">
            Demi keamanan, hanya akun yang nama atau URL-nya jelas sesuai layanan ini yang
            ditawarkan. Periksa nama/URL akun di brankas, atau isi manual kali ini.
          </p>
        </>
      ) : preselected && !showList ? (
        <>
          <h1 className="mt-5 text-center text-xl font-bold tracking-tight">
            Isi dengan {preselected.name}
            {identity(preselected) ? ` (${identity(preselected)})` : ""}?
          </h1>
          <p className="mt-2 text-center text-sm text-muted-foreground">
            Username dan password akun ini akan diisi ke {targetLabel}.
          </p>
          <div className="mt-6 flex items-center gap-3 rounded-2xl border border-border bg-card p-4 shadow-card">
            <AccountAvatar name={preselected.name} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{preselected.name}</p>
              <p className="truncate text-sm text-muted-foreground">
                {identity(preselected) || "Tanpa username"}
              </p>
            </div>
            <CategoryBadge name={preselected.category} />
          </div>
          <Button type="button" size="lg" className="mt-4 w-full" onClick={() => fill(preselected)}>
            Isi
          </Button>
          {matches.length > 1 && (
            <Button
              type="button"
              variant="subtle"
              size="lg"
              className="mt-2 w-full"
              onClick={() => setShowList(true)}
            >
              Pilih akun lain
            </Button>
          )}
        </>
      ) : (
        <>
          <h1 className="mt-5 text-center text-xl font-bold tracking-tight">Pilih akun</h1>
          <p className="mt-2 text-center text-sm text-muted-foreground">
            Akun yang cocok untuk {targetLabel}. Ketuk untuk mengisi.
          </p>
          <div className="mt-6 space-y-2">
            {matches.map((account) => (
              <button
                key={account.id}
                type="button"
                onClick={() => fill(account)}
                className="flex w-full items-center gap-3 rounded-2xl border border-border bg-card p-4 text-left shadow-card transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                <AccountAvatar name={account.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{account.name}</span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {identity(account) || "Tanpa username"}
                  </span>
                </span>
                <CategoryBadge name={account.category} />
              </button>
            ))}
          </div>
        </>
      )}

      <Button type="button" variant="outline" size="lg" className="mt-6 w-full" onClick={cancel}>
        Batal
      </Button>
    </Shell>
  );
}
