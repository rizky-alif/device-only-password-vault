import { ChevronRight, Camera, ClipboardPaste, Clock, KeyRound, Plus, SearchX, ShieldCheck, Star } from "lucide-react";
import { useMemo } from "react";

import { Button } from "@/components/ui/button";
import { auditVault } from "@/lib/vault/audit";
import { categoryIcon } from "@/lib/vault/categories";
import { searchAccounts } from "@/lib/vault/search";
import { useVault } from "@/lib/vault/store";

import { BackupReminderBanner } from "./BackupReminder";
import type { Navigate } from "./nav";
import { SearchBar } from "./SearchBar";
import { AccountAvatar, AccountRow, EmptyState, Panel, PanelTitle } from "./shared";

function greeting() {
  const h = new Date().getHours();
  return h < 11 ? "Good morning" : h < 15 ? "Good afternoon" : h < 19 ? "Good evening" : "Good night";
}

export function Dashboard({
  navigate,
  query,
  setQuery,
}: {
  navigate: Navigate;
  query: string;
  setQuery: (q: string) => void;
}) {
  const { accounts, categories } = useVault();
  const open = (a: { id: string }) => navigate({ name: "detail", id: a.id });

  const results = useMemo(() => (query.trim() ? searchAccounts(accounts, query) : null), [accounts, query]);
  const recent = useMemo(() => [...accounts].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5), [accounts]);
  const favorites = useMemo(() => accounts.filter((a) => a.favorite).slice(0, 8), [accounts]);
  const audit = useMemo(() => auditVault(accounts), [accounts]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of accounts) m.set(a.category.toLocaleLowerCase(), (m.get(a.category.toLocaleLowerCase()) ?? 0) + 1);
    return m;
  }, [accounts]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{greeting()}</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Your vault</h1>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0 sm:flex-wrap sm:justify-end">
          <Button variant="subtle" className="w-full sm:w-auto" onClick={() => navigate({ name: "photo" })}>
            <Camera /> <span className="hidden sm:inline">Tambah dari foto</span>
            <span className="sm:hidden">Dari foto</span>
          </Button>
          <Button variant="subtle" className="w-full sm:w-auto" onClick={() => navigate({ name: "paste" })}>
            <ClipboardPaste /> <span className="hidden sm:inline">Tambah dari teks</span>
            <span className="sm:hidden">Dari teks</span>
          </Button>
          <Button className="col-span-2 w-full sm:col-span-1 sm:w-auto" onClick={() => navigate({ name: "form" })}>
            <Plus /> Add Account
          </Button>
        </div>
      </div>

      <BackupReminderBanner />

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
          <KeyRound className="h-5 w-5 text-primary-soft" />
          <p className="mt-3 text-3xl font-bold tabular-nums">{accounts.length}</p>
          <p className="text-sm text-muted-foreground">Saved accounts</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4 shadow-card">
          <Star className="h-5 w-5 text-favorite" />
          <p className="mt-3 text-3xl font-bold tabular-nums">{accounts.filter((a) => a.favorite).length}</p>
          <p className="text-sm text-muted-foreground">Favorites</p>
        </div>
      </div>


      <button
        type="button"
        onClick={() => navigate({ name: "audit" })}
        className="flex w-full items-center gap-3 rounded-2xl border border-border bg-card p-4 text-left shadow-card transition-colors hover:bg-surface/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary-tint text-primary-soft">
          <ShieldCheck className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Audit keamanan</span>
          <span className="block truncate text-sm text-muted-foreground">
            {audit.score === null
              ? "Cek password lemah, berulang, dan yang sudah lama"
              : audit.findingCount === 0
                ? `Skor ${audit.score}/100 · ${audit.label} — tidak ada temuan`
                : `Skor ${audit.score}/100 · ${audit.label} — ${audit.findingCount} temuan perlu dicek`}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>

      <SearchBar value={query} onChange={setQuery} />

      {results ? (
        <Panel>
          <PanelTitle>
            {results.length} result{results.length === 1 ? "" : "s"}
          </PanelTitle>
          {results.length === 0 ? (
            <EmptyState icon={SearchX} title="No accounts found" text={`Nothing matches "${query.trim()}".`} />
          ) : (
            <div className="-mx-2 space-y-0.5">
              {results.map((a) => (
                <AccountRow key={a.id} account={a} onOpen={open} />
              ))}
            </div>
          )}
        </Panel>
      ) : accounts.length === 0 ? (
        <Panel>
          <EmptyState
            icon={KeyRound}
            title="Your vault is empty"
            text="Add your first account. It will be encrypted before it is saved on this device."
            action={
              <Button onClick={() => navigate({ name: "form" })}>
                <Plus /> Add Account
              </Button>
            }
          />
        </Panel>
      ) : (
        <>
          {favorites.length > 0 && (
            <Panel>
              <PanelTitle
                action={
                  <Button variant="link" size="sm" className="h-auto p-0" onClick={() => navigate({ name: "favorites" })}>
                    See all
                  </Button>
                }
              >
                Favorites
              </PanelTitle>
              <div className="scrollbar-none -mx-4 flex gap-3 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
                {favorites.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => open(a)}
                    className="flex w-24 shrink-0 flex-col items-center gap-2 rounded-xl p-2 text-center transition-colors hover:bg-surface/60"
                  >
                    <AccountAvatar name={a.name} className="h-12 w-12" />
                    <span className="w-full truncate text-xs font-medium">{a.name}</span>
                  </button>
                ))}
              </div>
            </Panel>
          )}

          <Panel>
            <PanelTitle
              action={
                <Button variant="link" size="sm" className="h-auto p-0" onClick={() => navigate({ name: "accounts" })}>
                  View all
                </Button>
              }
            >
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" /> Recently added
              </span>
            </PanelTitle>
            <div className="-mx-2 space-y-0.5">
              {recent.map((a) => (
                <AccountRow key={a.id} account={a} onOpen={open} />
              ))}
            </div>
          </Panel>
        </>
      )}

      {!results && (
        <Panel>
          <PanelTitle>Categories</PanelTitle>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {categories.map((c) => {
              const Icon = categoryIcon(c);
              return (
                <button
                  key={c}
                  onClick={() => navigate({ name: "accounts", category: c })}
                  className="flex flex-col items-center gap-1.5 rounded-xl bg-muted px-2 py-3 text-center transition-colors hover:bg-surface"
                >
                  <Icon className="h-5 w-5 text-primary-soft" />
                  <span className="w-full truncate text-xs font-medium">{c}</span>
                  <span className="text-[11px] text-muted-foreground">{counts.get(c.toLocaleLowerCase()) ?? 0}</span>
                </button>
              );
            })}
          </div>
          <Button variant="ghost" size="sm" className="mt-2 w-full text-muted-foreground" onClick={() => navigate({ name: "categories" })}>
            Manage categories <ChevronRight />
          </Button>
        </Panel>
      )}
    </div>
  );
}
