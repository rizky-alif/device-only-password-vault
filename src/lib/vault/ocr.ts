// "Tambah dari foto": OCR runs 100% locally on this device with
// Tesseract.js. The photo contains real passwords, so it is never sent
// to a server or online AI, never stored by the app, and never logged;
// only the recognised text reaches the same local parser as
// "Tambah dari teks", and only confirmed drafts reach the encrypted
// store. The OCR engine assets (worker, wasm core, ind+eng language
// data) are self-hosted under /ocr/ (copied from node_modules at build
// time by vite.config.ts), lazy-loaded only when this feature is used,
// excluded from the PWA precache, and runtime-cached by the service
// worker so OCR keeps working offline after the first online use.

export type OcrProgress = {
  /** Indonesian status line for the user. */
  status: string;
  /** 0..1 when the engine reports progress, otherwise null. */
  progress: number | null;
};

const STATUS_ID: Record<string, string> = {
  "loading tesseract core": "Menyiapkan mesin baca foto…",
  "initializing tesseract": "Menyiapkan mesin baca foto…",
  "loading language traineddata": "Mengunduh data bahasa (sekali saja)…",
  "initializing api": "Menyiapkan mesin baca foto…",
  "recognizing text": "Membaca teks di foto…",
};

/**
 * Light preprocessing that helps OCR without damaging the image:
 * upscale small photos, cap huge ones, grayscale + contrast stretch.
 * Falls back to the original file when canvas is unavailable.
 */
async function preprocess(file: File): Promise<Blob | File> {
  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 3000;
    const minWidth = 1600;
    let scale = 1;
    if (bitmap.width < minWidth) scale = Math.min(2.5, minWidth / bitmap.width);
    if (Math.max(bitmap.width, bitmap.height) * scale > maxDim) {
      scale = maxDim / Math.max(bitmap.width, bitmap.height);
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = image.data;
    // Grayscale, then stretch contrast between the 2nd and 98th
    // percentile so faint screenshots become readable.
    const hist = new Uint32Array(256);
    for (let i = 0; i < px.length; i += 4) {
      const g = Math.round(0.299 * px[i]! + 0.587 * px[i + 1]! + 0.114 * px[i + 2]!);
      px[i] = px[i + 1] = px[i + 2] = g;
      hist[g]!++;
    }
    const total = canvas.width * canvas.height;
    let lo = 0;
    let hi = 255;
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v]!;
      if (acc >= total * 0.02) {
        lo = v;
        break;
      }
    }
    acc = 0;
    for (let v = 255; v >= 0; v--) {
      acc += hist[v]!;
      if (acc >= total * 0.02) {
        hi = v;
        break;
      }
    }
    if (hi > lo + 16) {
      const f = 255 / (hi - lo);
      for (let i = 0; i < px.length; i += 4) {
        const g = Math.max(0, Math.min(255, Math.round((px[i]! - lo) * f)));
        px[i] = px[i + 1] = px[i + 2] = g;
      }
    }
    ctx.putImageData(image, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    return blob ?? file;
  } catch {
    return file;
  }
}

/**
 * Recognise text in a photo locally. Throws with an Indonesian message
 * the UI can show as-is. The image never leaves this device.
 */
export async function recognizePhotoText(
  file: File,
  onProgress?: (p: OcrProgress) => void,
): Promise<string> {
  onProgress?.({ status: "Menyiapkan foto…", progress: null });
  const image = await preprocess(file);
  // Lazy-load the engine only when the feature is actually used, so the
  // main bundle and first load stay light.
  const mod = await import("tesseract.js");
  const createWorker = mod.createWorker ?? mod.default?.createWorker;
  if (!createWorker) throw new Error("Mesin baca foto gagal dimuat. Coba lagi sambil online.");
  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  try {
    worker = await createWorker(["ind", "eng"], 1, {
      workerPath: "/ocr/worker.min.js",
      corePath: "/ocr/core",
      langPath: "/ocr/lang",
      gzip: true,
      logger: (m: { status: string; progress: number }) => {
        onProgress?.({
          status: STATUS_ID[m.status] ?? "Membaca foto…",
          progress: typeof m.progress === "number" ? m.progress : null,
        });
      },
    });
    const { data } = await worker.recognize(image);
    return data.text ?? "";
  } catch {
    throw new Error(
      "Foto gagal dibaca. Pastikan internet menyala untuk pemakaian pertama, atau coba foto yang lebih jelas.",
    );
  } finally {
    await worker?.terminate().catch(() => undefined);
  }
}
