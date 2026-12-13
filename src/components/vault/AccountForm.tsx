import { AlertTriangle, ArrowLeft, Check, Loader2, Sparkles, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { categoryIcon, suggestCategory } from "@/lib/vault/categories";
import { DEFAULT_GENERATOR, generatePassword } from "@/lib/vault/generator";
import { AccountAutosave, isAutosavable, type AutosaveStatus } from "@/lib/vault/autosave";
import { useVault } from "@/lib/vault/store";
import type { AccountInput } from "@/lib/vault/types";

import { noAutofillProps, PageHeading, Panel, PasswordInput, StrengthMeter } from "./shared";

export function AccountForm({
  id,
  defaultCategory,
  back,
  onSaved,
}: {
  id?: string | undefined;
  defaultCategory?: string | undefined;
  back: () => void;
  onSaved: (id: string) => void;
}) {
  const { accounts, categories, saveAccount, deleteAccount } = useVault();
  const existing = id ? accounts.find((a) => a.id === id) : undefined;
  const [form, setForm] = useState<AccountInput>(() => ({
    name: existing?.name ?? "",
    username: existing?.username ?? "",
    email: existing?.email ?? "",
    password: existing?.password ?? "",
    url: existing?.url ?? "",
    category: existing?.category ?? defaultCategory ?? "Others",
    notes: existing?.notes ?? "",
    favorite: existing?.favorite ?? false,
  }));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>(existing ? "saved" : "idle");
  const set = <K extends keyof AccountInput>(k: K, v: AccountInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  // Kategori otomatis: for a NEW entry the category follows the account
  // name/URL being typed (local rules only, see suggestCategory). It never
  // touches an existing entry being edited, and opening the form from a
  // category view (defaultCategory) counts as the user's own choice. The
  // moment the user picks a category by hand, auto-suggestion locks off
  // for this entry so it never fights their choice.
  const [categoryAuto, setCategoryAuto] = useState(!existing && !defaultCategory);
  const setName = (name: string) =>
    setForm((f) => ({
      ...f,
      name,
      category: categoryAuto ? suggestCategory(name, f.url) : f.category,
    }));
  const setUrl = (url: string) =>
    setForm((f) => ({
      ...f,
      url,
      category: categoryAuto ? suggestCategory(f.name, url) : f.category,
    }));
  const setCategoryManual = (category: string) => {
    setCategoryAuto(false);
    set("category", category);
  };

  // Auto-save pintar: valid drafts (name + password) save themselves ~1s
  // after typing stops, through the same encrypted store as manual saving.
  // The draft itself is only ever held in memory.
  const storeRef = useRef({ saveAccount, deleteAccount });
  storeRef.current = { saveAccount, deleteAccount };
  const autosaveRef = useRef<AccountAutosave | null>(null);
  if (!autosaveRef.current) {
    autosaveRef.current = new AccountAutosave({
      initial: existing,
      save: (input, ex) => storeRef.current.saveAccount(input, ex),
      remove: (accountId) => storeRef.current.deleteAccount(accountId),
      onState: setAutosaveStatus,
      onSaved: () => {
        toast.success("Tersimpan", {
          id: "account-autosave",
          duration: 6000,
          action: {
            label: "Undo",
            onClick: () => void autosaveRef.current?.undo(),
          },
        });
      },
      onUndo: (restored) => {
        if (restored) setForm(restored);
        toast("Auto-save dibatalkan", { id: "account-autosave" });
      },
      onError: (err) => {
        // Locking the vault mid-edit drops the in-memory draft quietly;
        // anything else must be visible, never swallowed.
        if (err instanceof Error && err.message === "Vault is locked") return;
        toast.error(err instanceof Error ? err.message : "Gagal menyimpan otomatis", {
          id: "account-autosave-error",
        });
      },
    });
  }
  const autosave = autosaveRef.current;

  useEffect(() => {
    autosave.update(form);
  }, [autosave, form]);

  // Leaving via tab navigation etc. flushes a pending valid draft.
  useEffect(() => {
    return () => {
      void autosave.dispose();
    };
  }, [autosave]);

  const close = async (finish: boolean) => {
    if (finish && !isAutosavable(form)) {
      setTouched(true);
      return;
    }
    setBusy(true);
    const saved = await autosave.flush();
    setBusy(false);
    if (autosave.status === "error") return; // stay so the user can retry
    if (finish && saved) onSaved(saved.id);
    else back();
  };

  const nameErr = touched && !form.name.trim() ? "Account name is required" : null;
  const pwErr = touched && !form.password ? "Password is required" : null;
  const categoryOptions = categories.some((c) => c === form.category) ? categories : [...categories, form.category];

  return (
    <div>
      <Button
        variant="ghost"
        className="-ml-3 mb-2"
        onClick={() => void close(false)}
        disabled={busy}
      >
        <ArrowLeft /> Kembali
      </Button>
      <PageHeading
        title={existing ? "Edit Account" : "Add Account"}
        subtitle="Encrypted on this device before saving"
      />
      <p
        aria-live="polite"
        className="mb-4 flex items-center gap-1.5 text-xs text-muted-foreground"
      >
        {autosaveStatus === "saved" && (
          <>
            <Check className="h-3.5 w-3.5 text-emerald-500" /> Tersimpan
          </>
        )}
        {autosaveStatus === "saving" && (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Menyimpan…
          </>
        )}
        {autosaveStatus === "pending" && "Belum tersimpan — menyimpan otomatis…"}
        {autosaveStatus === "idle" && "Tersimpan otomatis setelah nama & password terisi"}
        {autosaveStatus === "invalid" && (
          <>
            <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
            Nama & password wajib terisi — versi tersimpan terakhir tetap aman
          </>
        )}
        {autosaveStatus === "unsaved" && "Belum tersimpan — ubah sedikit untuk menyimpan lagi"}
        {autosaveStatus === "error" && (
          <>
            <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
            Gagal menyimpan — akan dicoba lagi saat kamu mengubah isi
          </>
        )}
      </p>

      {/* Deliberately not a <form>: username/email + password + submit is
          the login-form shape Chrome's "Save password?" prompt latches
          onto. Enter still finishes, like form submit did. */}
      <div
        className="space-y-4"
        onKeyDown={(e) => {
          if (e.key === "Enter" && !(e.target instanceof HTMLTextAreaElement)) {
            e.preventDefault();
            void close(true);
          }
        }}
      >
        <Panel className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="f-name">Account Name *</Label>
            <Input id="f-name" autoComplete="off" value={form.name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Instagram" aria-invalid={Boolean(nameErr)} />
            {nameErr && <p className="text-xs text-destructive">{nameErr}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="f-user">Username</Label>
            <Input id="f-user" value={form.username} autoComplete="off" {...noAutofillProps("mpv-account-user")} onChange={(e) => set("username", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="f-email">Email</Label>
            <Input id="f-email" type="text" inputMode="email" autoComplete="off" {...noAutofillProps("mpv-account-contact")} value={form.email} onChange={(e) => set("email", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="f-pw">Password *</Label>
              <Button
                type="button"
                variant="soft"
                size="sm"
                onClick={() => set("password", generatePassword(DEFAULT_GENERATOR))}
              >
                <Wand2 /> Generate
              </Button>
            </div>
            <PasswordInput id="f-pw" value={form.password} onChange={(e) => set("password", e.target.value)} aria-invalid={Boolean(pwErr)} />
            {pwErr ? <p className="text-xs text-destructive">{pwErr}</p> : form.password && <StrengthMeter password={form.password} />}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="f-url">Website URL</Label>
            <Input id="f-url" type="text" inputMode="url" autoComplete="off" {...noAutofillProps("mpv-account-site")} placeholder="instagram.com" value={form.url} onChange={(e) => setUrl(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Label htmlFor="f-cat">Category</Label>
              {categoryAuto && (form.name.trim() || form.url.trim()) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  <Sparkles className="h-3 w-3" /> Otomatis
                </span>
              )}
            </div>
            <Select value={form.category} onValueChange={setCategoryManual}>
              <SelectTrigger id="f-cat">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {categoryOptions.map((c) => {
                  const Icon = categoryIcon(c);
                  return (
                    <SelectItem key={c} value={c}>
                      <span className="flex items-center gap-2">
                        <Icon className="h-4 w-4 text-muted-foreground" /> {c}
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="f-notes">Notes</Label>
            <Textarea id="f-notes" autoComplete="off" value={form.notes} maxLength={5000} onChange={(e) => set("notes", e.target.value)} />
          </div>
          <label className="flex cursor-pointer items-center justify-between rounded-xl bg-muted px-3.5 py-3">
            <span className="text-sm font-medium">Add to favorites</span>
            <Switch checked={form.favorite} onCheckedChange={(v) => set("favorite", v)} aria-label="Favorite" />
          </label>
        </Panel>

        <div className="grid grid-cols-2 gap-3">
          <Button
            type="button"
            variant="subtle"
            size="lg"
            onClick={() => void close(false)}
            disabled={busy}
          >
            Kembali
          </Button>
          <Button type="button" size="lg" disabled={busy} onClick={() => void close(true)}>
            {busy && <Loader2 className="animate-spin" />}
            Selesai
          </Button>
        </div>
      </div>
    </div>
  );
}
