import { Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { categoryIcon, DEFAULT_CATEGORIES } from "@/lib/vault/categories";
import { useVault } from "@/lib/vault/store";

import { ConfirmDialog } from "./ConfirmDialog";
import type { Navigate } from "./nav";
import { PageHeading, Panel, PanelTitle } from "./shared";

const isDefault = (c: string) =>
  (DEFAULT_CATEGORIES as readonly string[]).some((d) => d.toLocaleLowerCase() === c.toLocaleLowerCase());

export function CategoriesView({ navigate }: { navigate: Navigate }) {
  const { accounts, categories, addCategory, removeCategory } = useVault();
  const [name, setName] = useState("");
  const [toDelete, setToDelete] = useState<string | null>(null);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of accounts) m.set(a.category.toLocaleLowerCase(), (m.get(a.category.toLocaleLowerCase()) ?? 0) + 1);
    return m;
  }, [accounts]);

  return (
    <div className="space-y-5">
      <PageHeading title="Categories" subtitle="Group your accounts to find them faster" />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {categories.map((c) => {
          const Icon = categoryIcon(c);
          const n = counts.get(c.toLocaleLowerCase()) ?? 0;
          return (
            <div key={c} className="relative">
              <button
                onClick={() => navigate({ name: "accounts", category: c })}
                className="flex w-full items-center gap-3 rounded-2xl border border-border bg-card p-4 text-left shadow-card transition-colors hover:border-primary/50"
              >
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary-tint text-primary-soft">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate font-semibold">{c}</p>
                  <p className="text-xs text-muted-foreground">
                    {n} account{n === 1 ? "" : "s"}
                  </p>
                </div>
              </button>
              {!isDefault(c) && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="absolute right-1.5 top-1.5 text-muted-foreground hover:text-destructive"
                  aria-label={`Delete category ${c}`}
                  onClick={() => setToDelete(c)}
                >
                  <Trash2 />
                </Button>
              )}
            </div>
          );
        })}
      </div>

      <Panel>
        <PanelTitle>New category</PanelTitle>
        <form
          autoComplete="off"
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await addCategory(name);
              toast.success("Category added");
              setName("");
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not add category");
            }
          }}
        >
          <Input value={name} autoComplete="off" maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="e.g. Banking" aria-label="Category name" />
          <Button type="submit" disabled={!name.trim()}>
            <Plus /> Add
          </Button>
        </form>
      </Panel>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete "${toDelete}"?`}
        description={
          <p>
            {counts.get(toDelete?.toLocaleLowerCase() ?? "")
              ? `${counts.get(toDelete?.toLocaleLowerCase() ?? "")} account(s) in this category will be moved to Others.`
              : "No accounts use this category."}
          </p>
        }
        confirmLabel="Delete category"
        onConfirm={async () => {
          if (!toDelete) return;
          await removeCategory(toDelete);
          toast.success("Category deleted");
          setToDelete(null);
        }}
      />
    </div>
  );
}
