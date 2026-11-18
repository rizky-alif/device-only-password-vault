import { ArrowLeft, Loader2, Wand2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { categoryIcon } from "@/lib/vault/categories";
import { DEFAULT_GENERATOR, generatePassword } from "@/lib/vault/generator";
import { useVault } from "@/lib/vault/store";
import type { AccountInput } from "@/lib/vault/types";

import { PageHeading, Panel, PasswordInput, StrengthMeter } from "./shared";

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
  const { accounts, categories, saveAccount } = useVault();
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
  const set = <K extends keyof AccountInput>(k: K, v: AccountInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  const nameErr = touched && !form.name.trim() ? "Account name is required" : null;
  const pwErr = touched && !form.password ? "Password is required" : null;
  const categoryOptions = categories.some((c) => c === form.category) ? categories : [...categories, form.category];

  return (
    <div>
      <Button variant="ghost" className="-ml-3 mb-2" onClick={back}>
        <ArrowLeft /> Cancel
      </Button>
      <PageHeading title={existing ? "Edit Account" : "Add Account"} subtitle="Encrypted on this device before saving" />

      <form
        noValidate
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setTouched(true);
          if (!form.name.trim() || !form.password) return;
          setBusy(true);
          try {
            const saved = await saveAccount(
              { ...form, username: form.username.trim(), email: form.email.trim(), url: form.url.trim() },
              existing,
            );
            toast.success(existing ? "Account updated" : "Account saved");
            onSaved(saved.id);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not save account");
            setBusy(false);
          }
        }}
      >
        <Panel className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="f-name">Account Name *</Label>
            <Input id="f-name" value={form.name} maxLength={120} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Instagram" aria-invalid={Boolean(nameErr)} />
            {nameErr && <p className="text-xs text-destructive">{nameErr}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="f-user">Username</Label>
            <Input id="f-user" value={form.username} autoCapitalize="off" autoCorrect="off" autoComplete="off" onChange={(e) => set("username", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="f-email">Email</Label>
            <Input id="f-email" type="email" inputMode="email" autoCapitalize="off" autoComplete="off" value={form.email} onChange={(e) => set("email", e.target.value)} />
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
            <Input id="f-url" type="url" inputMode="url" autoCapitalize="off" autoComplete="off" placeholder="instagram.com" value={form.url} onChange={(e) => set("url", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="f-cat">Category</Label>
            <Select value={form.category} onValueChange={(v) => set("category", v)}>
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
            <Textarea id="f-notes" value={form.notes} maxLength={5000} onChange={(e) => set("notes", e.target.value)} />
          </div>
          <label className="flex cursor-pointer items-center justify-between rounded-xl bg-muted px-3.5 py-3">
            <span className="text-sm font-medium">Add to favorites</span>
            <Switch checked={form.favorite} onCheckedChange={(v) => set("favorite", v)} aria-label="Favorite" />
          </label>
        </Panel>

        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="subtle" size="lg" onClick={back} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="lg" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}
            Save Account
          </Button>
        </div>
      </form>
    </div>
  );
}
