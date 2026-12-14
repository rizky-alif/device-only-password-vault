import { AlertTriangle, ArrowLeft, ClipboardPaste, Loader2, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { categoryIcon, suggestCategory } from "@/lib/vault/categories";
import { findDuplicate, parsePastedAccounts, type PastedAccountDraft } from "@/lib/vault/paste-import";
import { useVault } from "@/lib/vault/store";
import type { AccountInput } from "@/lib/vault/types";

import { noAutofillProps, PageHeading, Panel, PasswordInput } from "./shared";

// "Tambah dari teks": paste notepad text, review the guessed accounts in
// a preview, then save them all at once. The pasted text holds real
// passwords: it is processed only on this device, never sent or logged,
// and the textarea is cleared on save and on cancel. Nothing is saved
// silently and duplicates are flagged, never overwritten.

type Draft = PastedAccountDraft & {
  key: number;
  include: boolean;
  categoryAuto: boolean;
};

const EXAMPLE = `Pin Bank Jago
emailkamu@gmail.com
123456

Instagram
usernamekamu
Password: rahasia123

Akun DANA
Email: emailkamu@gmail.com
PIN: 123456`;

export function PasteImportView({
  back,
  onDone,
  initialText,
  source = "text",
}: {
  back: () => void;
  onDone: () => void;
  /** OCR result from "Tambah dari foto": jump straight to the preview. */
  initialText?: string;
  source?: "text" | "photo";
}) {
  const { accounts, categories, saveAccounts } = useVault();
  const [text, setText] = useState(initialText ?? "");
  const [drafts, setDrafts] = useState<Draft[] | null>(() =>
    initialText
      ? parsePastedAccounts(initialText).map((d, i) => ({
          ...d,
          key: i,
          include: !findDuplicate(d, accounts),
          categoryAuto: true,
        }))
      : null,
  );
  const [busy, setBusy] = useState(false);

  const duplicates = useMemo(
    () => (drafts ?? []).map((d) => findDuplicate(d, accounts)),
    [drafts, accounts],
  );
  const included = (drafts ?? []).filter((d) => d.include);
  const incompleteIncluded = included.filter((d) => !d.name.trim() || !d.password);
  const canSave = included.length > 0 && incompleteIncluded.length === 0 && !busy;

  const cancel = () => {
    setText("");
    setDrafts(null);
    back();
  };

  const preview = () => {
    const parsed = parsePastedAccounts(text);
    if (parsed.length === 0) {
      toast.error("Tidak ada akun yang terbaca", {
        description: "Tempel dulu isi notepad-nya, satu akun per blok, dipisah baris kosong.",
      });
      return;
    }
    setDrafts(
      parsed.map((d, i) => ({
        ...d,
        key: i,
        // Possible duplicates start skipped; the user can still keep them.
        include: !findDuplicate(d, accounts),
        categoryAuto: true,
      })),
    );
  };

  const update = (key: number, patch: Partial<Draft>) =>
    setDrafts((list) =>
      (list ?? []).map((d) => {
        if (d.key !== key) return d;
        const next = { ...d, ...patch };
        if (next.categoryAuto && (patch.name !== undefined || patch.url !== undefined)) {
          next.category = d.pinLabel ? "PIN" : suggestCategory(next.name, next.url);
        }
        return next;
      }),
    );

  const saveAll = async () => {
    if (!canSave) return;
    setBusy(true);
    try {
      const inputs: AccountInput[] = included.map(({ warnings: _w, pinLabel: _p, key: _k, include: _i, categoryAuto: _c, ...input }) => ({
        ...input,
        name: input.name.trim(),
      }));
      const saved = await saveAccounts(inputs);
      setText("");
      setDrafts(null);
      toast.success(`${saved.length} akun tersimpan`, {
        description:
          source === "photo"
            ? "Jangan lupa export backup baru ke Drive, lalu hapus foto/screenshot-nya dari galeri setelah yakin."
            : "Jangan lupa export backup baru ke Drive, lalu hapus catatan notepad-nya setelah yakin.",
        duration: 8000,
      });
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan akun");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <Button variant="ghost" className="-ml-3 mb-2" onClick={cancel} disabled={busy}>
        <ArrowLeft /> Kembali
      </Button>
      <PageHeading
        title={source === "photo" ? "Tambah dari foto" : "Tambah dari teks"}
        subtitle={
          source === "photo"
            ? "Periksa hasil bacaan foto, baru simpan"
            : "Tempel isi notepad, periksa pratinjau, baru simpan"
        }
      />

      {drafts === null ? (
        <div className="space-y-4">
          <Panel className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Copy catatan password dari notepad kamu, tempel di bawah, lalu periksa hasil
              tebakannya sebelum disimpan. Teks hanya diproses di perangkat ini — tidak dikirim
              ke mana pun dan tidak disimpan mentah. Jangan kirim isi notepad ke chat mana pun.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="paste-text">Teks dari notepad</Label>
              <Textarea
                id="paste-text"
                autoComplete="off"
                {...noAutofillProps("mpv-paste-text")}
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={12}
                placeholder={EXAMPLE}
                className="font-mono text-sm"
              />
            </div>
            <div className="rounded-xl bg-muted px-3.5 py-3 text-sm text-muted-foreground">
              <p className="font-medium text-foreground">Contoh format yang bisa dibaca</p>
              <pre className="mt-1.5 whitespace-pre-wrap font-mono text-xs">{EXAMPLE}</pre>
              <p className="mt-2">
                Satu akun per blok, dipisah baris kosong. Label seperti Email:, Password:, PIN:
                juga bisa. Satu baris ringkas juga bisa, misalnya: Instagram emailkamu@gmail.com
                rahasia123
              </p>
            </div>
          </Panel>
          <div className="grid grid-cols-2 gap-3">
            <Button type="button" variant="subtle" size="lg" onClick={cancel}>
              Batal
            </Button>
            <Button type="button" size="lg" onClick={preview} disabled={!text.trim()}>
              <ClipboardPaste /> Periksa pratinjau
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {drafts.length} akun terbaca. Periksa dan betulkan dulu — belum ada yang tersimpan.
            Akun yang mirip dengan yang sudah ada ditandai dan awalnya dilewati.
            {source === "photo" &&
              " Periksa password-nya pelan-pelan: huruf mirip bisa ketukar saat dibaca dari foto, misalnya 0 dengan O atau 1 dengan l."}
          </p>
          {drafts.map((d, i) => {
            const duplicate = duplicates[i];
            const incomplete = !d.name.trim() || !d.password;
            const categoryOptions = categories.some((c) => c === d.category)
              ? categories
              : [...categories, d.category];
            return (
              <Panel key={d.key} className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold">
                    Akun {i + 1}
                    {d.name.trim() ? `: ${d.name.trim()}` : ""}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground hover:text-destructive"
                    aria-label={`Hapus akun ${i + 1} dari daftar`}
                    onClick={() => setDrafts((list) => (list ?? []).filter((x) => x.key !== d.key))}
                  >
                    <Trash2 />
                  </Button>
                </div>

                {duplicate && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-sm">
                    <p className="flex items-center gap-1.5 font-medium">
                      <AlertTriangle className="h-4 w-4 text-amber-500" /> Kemungkinan duplikat
                    </p>
                    <p className="mt-0.5 text-muted-foreground">
                      Sudah ada akun “{duplicate.name}” dengan username/email yang sama di Vault.
                      Akun lama tidak akan ditimpa. Nyalakan “Tetap simpan” kalau ini memang akun
                      terpisah.
                    </p>
                  </div>
                )}
                {incomplete && (
                  <p className="flex items-center gap-1.5 text-sm text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="h-4 w-4" /> Belum lengkap: nama dan password/PIN
                    wajib terisi, atau hapus akun ini dari daftar.
                  </p>
                )}
                {d.warnings
                  .filter((w) => !w.includes("kosong"))
                  .map((w) => (
                    <p key={w} className="flex items-center gap-1.5 text-sm text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="h-4 w-4 shrink-0" /> {w}
                    </p>
                  ))}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor={`paste-name-${d.key}`}>Nama akun *</Label>
                    <Input
                      id={`paste-name-${d.key}`}
                      autoComplete="off"
                      value={d.name}
                      maxLength={120}
                      onChange={(e) => update(d.key, { name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <Label htmlFor={`paste-cat-${d.key}`}>Kategori</Label>
                      {d.categoryAuto && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          <Sparkles className="h-3 w-3" /> Otomatis
                        </span>
                      )}
                    </div>
                    <Select
                      value={d.category}
                      onValueChange={(category) => update(d.key, { category, categoryAuto: false })}
                    >
                      <SelectTrigger id={`paste-cat-${d.key}`}>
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
                    <Label htmlFor={`paste-user-${d.key}`}>Username</Label>
                    <Input
                      id={`paste-user-${d.key}`}
                      autoComplete="off"
                      {...noAutofillProps(`mpv-paste-user-${d.key}`)}
                      value={d.username}
                      onChange={(e) => update(d.key, { username: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`paste-email-${d.key}`}>Email</Label>
                    <Input
                      id={`paste-email-${d.key}`}
                      type="text"
                      inputMode="email"
                      autoComplete="off"
                      {...noAutofillProps(`mpv-paste-contact-${d.key}`)}
                      value={d.email}
                      onChange={(e) => update(d.key, { email: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`paste-pw-${d.key}`}>Password / PIN *</Label>
                    <PasswordInput
                      id={`paste-pw-${d.key}`}
                      value={d.password}
                      onChange={(e) => update(d.key, { password: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`paste-url-${d.key}`}>Website URL</Label>
                    <Input
                      id={`paste-url-${d.key}`}
                      type="text"
                      inputMode="url"
                      autoComplete="off"
                      {...noAutofillProps(`mpv-paste-site-${d.key}`)}
                      value={d.url}
                      onChange={(e) => update(d.key, { url: e.target.value })}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`paste-notes-${d.key}`}>Catatan</Label>
                  <Textarea
                    id={`paste-notes-${d.key}`}
                    autoComplete="off"
                    value={d.notes}
                    maxLength={5000}
                    rows={2}
                    onChange={(e) => update(d.key, { notes: e.target.value })}
                  />
                </div>
                <label className="flex cursor-pointer items-center justify-between rounded-xl bg-muted px-3.5 py-3">
                  <span className="text-sm font-medium">
                    {duplicate ? "Tetap simpan akun ini" : "Simpan akun ini"}
                  </span>
                  <Switch
                    checked={d.include}
                    onCheckedChange={(v) => update(d.key, { include: v })}
                    aria-label={`Simpan akun ${i + 1}`}
                  />
                </label>
              </Panel>
            );
          })}

          {drafts.length === 0 && (
            <Panel>
              <p className="text-sm text-muted-foreground">
                Semua akun sudah dihapus dari daftar. Kembali untuk menempel teks lain, atau batal.
              </p>
            </Panel>
          )}
          {incompleteIncluded.length > 0 && (
            <p className="text-sm text-amber-600 dark:text-amber-400">
              {incompleteIncluded.length} akun yang dipilih belum lengkap — lengkapi nama dan
              password/PIN-nya, matikan “Simpan akun ini”, atau hapus dari daftar dulu.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Button type="button" variant="subtle" size="lg" onClick={cancel} disabled={busy}>
              Batal
            </Button>
            <Button type="button" size="lg" onClick={() => void saveAll()} disabled={!canSave}>
              {busy && <Loader2 className="animate-spin" />}
              Simpan semua ({included.length})
            </Button>
          </div>
          <Button
            type="button"
            variant="ghost"
            className="w-full text-muted-foreground"
            onClick={() => (source === "photo" ? cancel() : setDrafts(null))}
            disabled={busy}
          >
            {source === "photo" ? "Kembali ke foto" : "Kembali edit teks"}
          </Button>
        </div>
      )}
    </div>
  );
}
