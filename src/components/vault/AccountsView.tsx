import { Camera, ClipboardPaste, Plus, SearchX, KeyRound } from "lucide-react";
import { useMemo } from "react";

import { Button } from "@/components/ui/button";
import { searchAccounts } from "@/lib/vault/search";
import { useVault } from "@/lib/vault/store";
import { cn } from "@/lib/utils";

import type { Navigate } from "./nav";
import { SearchBar } from "./SearchBar";
import { AccountRow, EmptyState, PageHeading, Panel } from "./shared";

export function AccountsView({
  navigate,
  query,
  setQuery,
  category,
  setCategory,
}: {
  navigate: Navigate;
  query: string;
  setQuery: (q: string) => void;
  category: string | null;
  setCategory: (c: string | null) => void;
}) {
  const { accounts, categories } = useVault();
  const results = useMemo(() => searchAccounts(accounts, query, category), [accounts, query, category]);

  return (
    <div>
      <PageHeading
        title={category ?? "All Accounts"}
        subtitle={`${accounts.length} saved account${accounts.length === 1 ? "" : "s"}`}
        action={
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0 sm:flex-wrap sm:justify-end">
            <Button variant="subtle" className="w-full sm:w-auto" onClick={() => navigate({ name: "photo" })}>
              <Camera /> <span className="hidden sm:inline">Tambah dari foto</span>
              <span className="sm:hidden">Dari foto</span>
            </Button>
            <Button variant="subtle" className="w-full sm:w-auto" onClick={() => navigate({ name: "paste" })}>
              <ClipboardPaste /> <span className="hidden sm:inline">Tambah dari teks</span>
              <span className="sm:hidden">Dari teks</span>
            </Button>
            <Button
              className="col-span-2 w-full sm:col-span-1 sm:w-auto"
              onClick={() => navigate(category ? { name: "form", category } : { name: "form" })}
            >
              <Plus /> Add Account
            </Button>
          </div>
        }
      />
      <SearchBar value={query} onChange={setQuery} />

      <div className="scrollbar-none -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6">
        {[null, ...categories].map((c) => (
          <button
            key={c ?? "__all"}
            onClick={() => setCategory(c)}
            aria-pressed={category === c}
            className={cn(
              "shrink-0 rounded-full border border-border px-3.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
              category?.toLocaleLowerCase() === c?.toLocaleLowerCase() &&
                "border-primary bg-primary-tint text-primary-soft",
            )}
          >
            {c ?? "All"}
          </button>
        ))}
      </div>

      <Panel className="mt-4 px-2 py-2 sm:px-2 sm:py-2">
        {results.length > 0 ? (
          <div className="space-y-0.5">
            {results.map((a) => (
              <AccountRow key={a.id} account={a} onOpen={(x) => navigate({ name: "detail", id: x.id })} />
            ))}
          </div>
        ) : accounts.length === 0 ? (
          <EmptyState
            icon={KeyRound}
            title="No accounts yet"
            text="Tap Add Account to save your first password."
          />
        ) : (
          <EmptyState
            icon={SearchX}
            title="No accounts found"
            text={query.trim() ? `Nothing matches "${query.trim()}"${category ? ` in ${category}` : ""}.` : `No accounts in ${category}.`}
            action={
              <Button variant="subtle" size="sm" onClick={() => { setQuery(""); setCategory(null); }}>
                Clear filters
              </Button>
            }
          />
        )}
      </Panel>
    </div>
  );
}
