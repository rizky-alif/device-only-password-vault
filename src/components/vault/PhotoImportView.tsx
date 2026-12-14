import { AlertTriangle, ArrowLeft, Camera, ClipboardPaste, ImageUp, Loader2, ScanText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { recognizePhotoText, type OcrProgress } from "@/lib/vault/ocr";
import { parsePastedAccounts } from "@/lib/vault/paste-import";

import { PasteImportView } from "./PasteImportView";
import { PageHeading, Panel } from "./shared";

// "Tambah dari foto": pick one photo (camera on phones, upload
// everywhere), OCR it locally on this device, then review the guessed
// accounts in the exact same mandatory preview as "Tambah dari teks".
// The photo holds real passwords: it is never sent anywhere, never
// stored by the app, and the object URL is revoked on cancel, on
// replacing the photo, and after handing the text to the preview.

/** Phones get a camera button; PC/laptop only upload, as the user asked. */
export function useIsPhone(): boolean {
  const [isPhone, setIsPhone] = useState(false);
  useEffect(() => {
    const coarse = window.matchMedia("(pointer: coarse)");
    const small = window.matchMedia("(max-width: 767px)");
    const update = () => setIsPhone(coarse.matches && small.matches);
    update();
    coarse.addEventListener("change", update);
    small.addEventListener("change", update);
    return () => {
      coarse.removeEventListener("change", update);
      small.removeEventListener("change", update);
    };
  }, []);
  return isPhone;
}

export function PhotoImportView({
  back,
  onDone,
  onPasteText,
}: {
  back: () => void;
  onDone: () => void;
  onPasteText: () => void;
}) {
  const isPhone = useIsPhone();
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocrText, setOcrText] = useState<string | null>(null);

  const clearPhoto = () => {
    setPreviewUrl((url) => {
      if (url) URL.revokeObjectURL(url);
      return null;
    });
    setFile(null);
    setError(null);
    setProgress(null);
    if (cameraRef.current) cameraRef.current.value = "";
    if (uploadRef.current) uploadRef.current.value = "";
  };

  // Never keep the photo around after leaving this view.
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  const pick = (picked: File | undefined) => {
    if (!picked) return;
    if (!picked.type.startsWith("image/")) {
      toast.error("File itu bukan foto", { description: "Pilih foto atau screenshot berisi catatan akun." });
      return;
    }
    clearPhoto();
    setFile(picked);
    setPreviewUrl(URL.createObjectURL(picked));
  };

  const cancel = () => {
    clearPhoto();
    back();
  };

  const readPhoto = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const text = await recognizePhotoText(file, setProgress);
      if (!text.trim() || parsePastedAccounts(text).length === 0) {
        setError(
          "Tidak ada teks akun yang terbaca dari foto ini. Coba foto yang lebih jelas dan tegak, screenshot notepad-nya, atau tempel teksnya manual.",
        );
        return;
      }
      clearPhoto();
      setOcrText(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Foto gagal dibaca. Coba foto lain.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  if (ocrText !== null) {
    return (
      <PasteImportView
        back={() => setOcrText(null)}
        onDone={onDone}
        initialText={ocrText}
        source="photo"
      />
    );
  }

  const pct =
    progress?.progress != null ? Math.round(Math.min(1, Math.max(0, progress.progress)) * 100) : null;

  return (
    <div>
      <Button variant="ghost" className="-ml-3 mb-2" onClick={cancel} disabled={busy}>
        <ArrowLeft /> Kembali
      </Button>
      <PageHeading
        title="Tambah dari foto"
        subtitle={
          isPhone
            ? "Foto catatan akun, periksa pratinjau, baru simpan"
            : "Upload foto catatan akun, periksa pratinjau, baru simpan"
        }
      />

      <div className="space-y-4">
        <Panel className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Satu foto boleh berisi banyak akun, misalnya screenshot notepad. Foto hanya dibaca di
            perangkat ini — tidak dikirim ke server, tidak disimpan aplikasi. Jangan kirim foto
            password ke chat mana pun.
          </p>
          <p className="flex items-start gap-1.5 text-sm text-amber-600 dark:text-amber-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            Periksa password-nya pelan-pelan di pratinjau: huruf mirip bisa ketukar, misalnya 0
            dengan O atau 1 dengan l. Foto tulisan tangan hasilnya biasanya jelek — screenshot
            atau tulisan cetak yang tegak paling bagus. Pemakaian pertama perlu internet untuk
            mengunduh mesin bacanya sekali, setelah itu bisa offline.
          </p>

          {/* Hidden file inputs: camera capture only offered on phones. */}
          {isPhone && (
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              aria-label="Ambil foto dengan kamera"
              onChange={(e) => pick(e.target.files?.[0])}
            />
          )}
          <input
            ref={uploadRef}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="Upload foto"
            onChange={(e) => pick(e.target.files?.[0])}
          />

          {previewUrl ? (
            <div className="space-y-3">
              <img
                src={previewUrl}
                alt="Foto catatan akun yang dipilih"
                className="max-h-80 w-full rounded-xl border border-border object-contain"
              />
              <p className="truncate text-sm text-muted-foreground">{file?.name}</p>
            </div>
          ) : (
            <div className={isPhone ? "grid grid-cols-2 gap-3" : "grid grid-cols-1 gap-3"}>
              {isPhone && (
                <Button type="button" size="lg" onClick={() => cameraRef.current?.click()}>
                  <Camera /> Kamera
                </Button>
              )}
              <Button
                type="button"
                variant={isPhone ? "subtle" : "default"}
                size="lg"
                onClick={() => uploadRef.current?.click()}
              >
                <ImageUp /> Upload foto
              </Button>
            </div>
          )}

          {busy && (
            <div className="space-y-2" aria-live="polite">
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {progress?.status ?? "Membaca foto…"}
                {pct !== null && <span className="tabular-nums">{pct}%</span>}
              </p>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: pct !== null ? `${pct}%` : "30%" }}
                />
              </div>
            </div>
          )}
          {error && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-sm">
              <p className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="h-4 w-4 text-amber-500" /> Foto belum terbaca
              </p>
              <p className="mt-0.5 text-muted-foreground">{error}</p>
              <Button type="button" variant="subtle" className="mt-3" onClick={onPasteText}>
                <ClipboardPaste /> Tempel teks manual
              </Button>
            </div>
          )}
        </Panel>

        {previewUrl && (
          <div className="grid grid-cols-2 gap-3">
            <Button
              type="button"
              variant="subtle"
              size="lg"
              onClick={clearPhoto}
              disabled={busy}
            >
              Ganti foto
            </Button>
            <Button type="button" size="lg" onClick={() => void readPhoto()} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <ScanText />} Baca foto
            </Button>
          </div>
        )}
        <Button type="button" variant="ghost" className="w-full text-muted-foreground" onClick={cancel} disabled={busy}>
          Batal
        </Button>
      </div>
    </div>
  );
}
