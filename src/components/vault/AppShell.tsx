import {
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  Lock,
  Settings,
  Sparkles,
  Star,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { useVault } from "@/lib/vault/store";
import { cn } from "@/lib/utils";

import { AccountDetail } from "./AccountDetail";
import { AuditView } from "./AuditView";
import { AccountForm } from "./AccountForm";
import { AccountsView } from "./AccountsView";
import { CategoriesView } from "./CategoriesView";
import { Dashboard } from "./Dashboard";
import { FavoritesView } from "./FavoritesView";
import { GeneratorView } from "./GeneratorView";
import { PasteImportView } from "./PasteImportView";
import { PhotoImportView } from "./PhotoImportView";
import type { TabName, View } from "./nav";
import { SettingsView } from "./SettingsView";
import { AppLogo } from "./shared";

const TABS: { name: TabName; label: string; short: string; icon: LucideIcon }[] = [
  { name: "dashboard", label: "Dashboard", short: "Home", icon: LayoutDashboard },
  { name: "accounts", label: "All Accounts", short: "Accounts", icon: ListChecks },
  { name: "favorites", label: "Favorites", short: "Favorites", icon: Star },
  { name: "categories", label: "Categories", short: "Categories", icon: FolderKanban },
  { name: "generator", label: "Password Generator", short: "Generate", icon: Sparkles },
  { name: "settings", label: "Settings", short: "Settings", icon: Settings },
];

function tabOf(view: View): TabName {
  if (view.name === "audit") return "dashboard";
  if (view.name === "detail" || view.name === "form" || view.name === "paste" || view.name === "photo") return "accounts";
  return view.name;
}

export function AppShell() {
  const { lock } = useVault();
  const [stack, setStack] = useState<View[]>([{ name: "dashboard" }]);
  const [query, setQuery] = useState("");
  const view: View = stack[stack.length - 1] ?? { name: "dashboard" };

  const navigate = useCallback((next: View) => {
    setStack((s) => {
      // Tabs reset the stack; detail/form views push on top.
      if (next.name === "detail" || next.name === "form" || next.name === "paste" || next.name === "photo" || next.name === "audit") return [...s, next];
      return [next];
    });
  }, []);
  const back = useCallback(() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)), []);
  const replace = useCallback((next: View) => setStack((s) => [...s.slice(0, -1), next]), []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view]);

  const active = tabOf(view);

  return (
    <div className="min-h-dvh md:pl-64">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-sidebar-border bg-sidebar p-4 md:flex">
        <div className="mb-8 flex items-center gap-3 px-2 pt-2">
          <AppLogo size="sm" />
          <div>
            <p className="font-bold leading-tight">My Password Vault</p>
            <p className="text-xs text-muted-foreground">Local & encrypted</p>
          </div>
        </div>
        <nav className="flex flex-1 flex-col gap-1" aria-label="Main">
          {TABS.map((t) => (
            <button
              key={t.name}
              onClick={() => navigate({ name: t.name } as View)}
              aria-current={active === t.name ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground",
                active === t.name && "bg-sidebar-accent text-foreground",
              )}
            >
              <t.icon className={cn("h-4.5 w-4.5", active === t.name && "text-primary-soft")} />
              {t.label}
            </button>
          ))}
        </nav>
        <Button variant="subtle" onClick={() => lock("manual")}>
          <Lock /> Lock vault
        </Button>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-border bg-background/85 px-4 py-3 pt-safe backdrop-blur-md md:hidden">
        <div className="flex items-center gap-2.5">
          <AppLogo size="sm" />
          <span className="font-bold">My Password Vault</span>
        </div>
        <Button variant="ghost" size="icon" onClick={() => lock("manual")} aria-label="Lock vault">
          <Lock />
        </Button>
      </header>

      <main key={stack.length + view.name} className="animate-rise mx-auto w-full max-w-4xl px-4 pb-28 pt-5 sm:px-6 md:pb-12 md:pt-10">
        {view.name === "dashboard" && <Dashboard navigate={navigate} query={query} setQuery={setQuery} />}
        {view.name === "accounts" && (
          <AccountsView
            navigate={navigate}
            query={query}
            setQuery={setQuery}
            category={view.category ?? null}
            setCategory={(c) => replace({ name: "accounts", category: c })}
          />
        )}
        {view.name === "favorites" && <FavoritesView navigate={navigate} />}
        {view.name === "categories" && <CategoriesView navigate={navigate} />}
        {view.name === "generator" && <GeneratorView />}
        {view.name === "settings" && <SettingsView navigate={navigate} />}
        {view.name === "audit" && <AuditView navigate={navigate} back={back} />}
        {view.name === "detail" && <AccountDetail id={view.id} back={back} navigate={navigate} />}
        {view.name === "paste" && (
          <PasteImportView back={back} onDone={() => navigate({ name: "accounts" })} />
        )}
        {view.name === "photo" && (
          <PhotoImportView
            back={back}
            onDone={() => navigate({ name: "accounts" })}
            onPasteText={() => replace({ name: "paste" })}
          />
        )}
        {view.name === "form" && (
          <AccountForm
            id={view.id}
            defaultCategory={view.category}
            back={back}
            onSaved={(id) => (view.id ? back() : replace({ name: "detail", id }))}
          />
        )}
      </main>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-sidebar/95 pb-safe backdrop-blur-md md:hidden"
      >
        <div className="grid grid-cols-6">
          {TABS.map((t) => (
            <button
              key={t.name}
              onClick={() => navigate({ name: t.name } as View)}
              aria-current={active === t.name ? "page" : undefined}
              aria-label={t.label}
              className={cn(
                "flex flex-col items-center gap-1 py-2.5 text-[10px] font-medium text-muted-foreground transition-colors",
                active === t.name && "text-primary-soft",
              )}
            >
              <t.icon className="h-5 w-5" />
              {t.short}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
