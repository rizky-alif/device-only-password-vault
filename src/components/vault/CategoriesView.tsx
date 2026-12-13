import { ArrowRight, Plus, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  categoryIcon,
  DEFAULT_CATEGORIES,
  planCategoryTidy,
  type CategoryTidySuggestion,
} from "@/lib/vault/categories";
import { useVault } from "@/lib/vault/store";

import { ConfirmDialog } from "./ConfirmDialog";
import type { Navigate } from "./nav";
import { PageHeading, Panel, PanelTitle } from "./shared";

const isDefault = (c: string) =>
  (DEFAULT_CATEGORIES as readonly string[]).some((d) => d.toLocaleLowerCase() === c.toLocaleLowerCase());

export function CategoriesView({ navigate }: { navigate: Navigate }) {
  const { accounts, categories, addCategory, removeCategory, applyCategoryTidy } = useVault();
  const [name, setName] = useState("");
  const [toDelete, setToDelete] = useState<string | null>(null);
  // "Rapikan kategori" preview: computed on tap, applied only on confirm.
  const [tidyPlan, setTidyPlan] = useState<CategoryTidySuggestion[] | null>(null);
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
        <PanelTitle>Rapikan kategori</PanelTitle>
        <p className="mb-3 text-sm text-muted-foreground">
          Cek akun lama dan usulkan kategori yang lebih pas, misalnya akun bank yang masih di
          kategori lain. Kamu lihat dulu daftar perubahannya dan menyetujui sebelum ada yang
          dipindah — tidak ada yang berubah diam-diam.
        </p>
        <Button
          variant="soft"
          onClick={() => {
            const plan = planCategoryTidy(accounts);
            if (plan.length === 0) {
              toast.success("Kategori sudah rapi", {
                description: "Tidak ada akun yang perlu dipindah.",
              });
              return;
            }
            setTidyPlan(plan);
          }}
        >
          <Sparkles /> Rapikan kategori
        </Button>
      </Panel>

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

      <ConfirmDialog
        open={tidyPlan !== null}
        onOpenChange={(o) => !o && setTidyPlan(null)}
        title="Rapikan kategori?"
        description={
          <div className="space-y-2">
            <p>
              {tidyPlan?.length ?? 0} akun akan dipindah ke kategori yang lebih pas. Batal berarti
              tidak ada yang berubah.
            </p>
            <ul className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {(tidyPlan ?? []).map((step) => (
                <li
                  key={step.accountId}
                  className="flex items-center gap-2 rounded-lg bg-muted px-2.5 py-1.5 text-left"
                >
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                    {step.name}
                  </span>
                  <span className="shrink-0">{step.from}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                  <span className="shrink-0 font-semibold text-foreground">{step.to}</span>
                </li>
              ))}
            </ul>
          </div>
        }
        confirmLabel={`Terapkan (${tidyPlan?.length ?? 0})`}
        destructive={false}
        onConfirm={async () => {
          if (!tidyPlan) return;
          try {
            const moved = await applyCategoryTidy(tidyPlan);
            toast.success(
              moved > 0 ? `${moved} akun dipindah kategorinya` : "Tidak ada akun yang dipindah",
              moved > 0
                ? { description: "Jangan lupa export backup baru ke Drive." }
                : undefined,
            );
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Gagal merapikan kategori");
          }
          setTidyPlan(null);
        }}
      />
    </div>
  );
}
