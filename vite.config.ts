// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";

// Changes on every build so the offline copy of the start page refreshes with each release.
const BUILD_ID = Date.now().toString(36);

// Where the built client files actually land depends on the build environment:
// @lovable.dev/vite-tanstack-config pins nitro's publicDir to dist/client only
// inside the Lovable sandbox; everywhere else nitro uses its default
// .output/public. The service worker must be generated into (and precache
// from) that same directory — pointing it at dist/client unconditionally made
// non-sandbox builds precache nothing but "/" and write sw.js where it is
// never served, so the app could not open offline.
const IS_LOVABLE_SANDBOX =
  process.env["LOVABLE_SANDBOX"] === "1" || Boolean(process.env["DEV_SERVER__PROJECT_PATH"]);
const CLIENT_OUT_DIR = IS_LOVABLE_SANDBOX ? "dist/client" : ".output/public";

// "Tambah dari foto" OCR assets, self-hosted from our own origin and
// lazy-loaded only when the feature is used: the Tesseract.js worker,
// its LSTM wasm cores (the worker picks the SIMD variant the device
// supports), and Indonesian + English language data. They are copied
// from node_modules at build time (binary files never enter the repo),
// excluded from the PWA precache below, and runtime-cached by the
// service worker after first use so OCR then works offline. The photo
// itself is only ever read on the device; nothing is uploaded.
const OCR_ASSETS: [string, string][] = [
  ["node_modules/tesseract.js/dist/worker.min.js", "ocr/worker.min.js"],
  ["node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js", "ocr/core/tesseract-core-lstm.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "ocr/core/tesseract-core-simd-lstm.wasm.js"],
  [
    "node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js",
    "ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js",
  ],
  ["node_modules/@tesseract.js-data/ind/4.0.0_best_int/ind.traineddata.gz", "ocr/lang/ind.traineddata.gz"],
  ["node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "ocr/lang/eng.traineddata.gz"],
];

function copyOcrAssets() {
  return {
    name: "copy-ocr-assets",
    apply: "build" as const,
    closeBundle() {
      for (const [src, dest] of OCR_ASSETS) {
        if (!existsSync(src)) {
          throw new Error(`OCR asset missing: ${src} (run bun install)`);
        }
        const target = join(CLIENT_OUT_DIR, dest);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(src, target);
      }
    },
  };
}

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  plugins: [
    copyOcrAssets(),
    // Offline support: precache built app files and the start page only (never vault data).
    // Registration happens solely in src/lib/pwa.ts, which refuses dev and Lovable preview hosts.
    VitePWA({
      strategies: "generateSW",
      filename: "sw.js",
      outDir: CLIENT_OUT_DIR,
      registerType: "autoUpdate",
      injectRegister: null,
      manifest: false,
      devOptions: { enabled: false },
      workbox: {
        globDirectory: CLIENT_OUT_DIR,
        globPatterns: ["**/*.{js,css,woff,woff2,png,svg,ico,webmanifest,wasm}"],
        globIgnores: ["**/_headers", "sw.js", "workbox-*.js", "ocr/**"],
        // The app is a single server-rendered page, so the start page itself is precached
        // and serves as the offline shell for every navigation.
        additionalManifestEntries: [{ url: "/", revision: BUILD_ID }],
        navigateFallback: "/",
        navigateFallbackDenylist: [/^\/api\//, /^\/~oauth(?:\/|$)/],
        cleanupOutdatedCaches: true,
        // A published update must take over immediately, without waiting
        // for every tab / the installed app to close: skipWaiting +
        // clientsClaim have been on since the offline rebuild, and
        // src/lib/pwa.ts reloads a controlled page exactly once when the
        // new worker takes over. The imported listener additionally lets
        // the page promote a worker that somehow still ends up waiting
        // (SKIP_WAITING message) — on 2026-12-15 a published layout fix
        // kept showing the old version on the user's phone until the
        // ?sw=off escape hatch was used, so the update path now has no
        // step that depends on the user closing anything.
        clientsClaim: true,
        skipWaiting: true,
        importScripts: ["/sw-skip-waiting.js"],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        runtimeCaching: [
          {
            // OCR engine assets: downloaded once on first use of
            // "Tambah dari foto", then served from cache offline.
            // Never precached, so other users never pay the download.
            urlPattern: ({ url }) =>
              url.origin === self.location.origin && url.pathname.startsWith("/ocr/"),
            handler: "CacheFirst",
            options: {
              cacheName: "ocr-assets",
              expiration: { maxEntries: 20, maxAgeSeconds: 365 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Hashed build assets are immutable; cache any the precache missed
            // (e.g. a chunk added by a future deploy) after the first online visit.
            urlPattern: ({ url }) =>
              url.origin === self.location.origin && url.pathname.startsWith("/assets/"),
            handler: "CacheFirst",
            options: {
              cacheName: "static-assets",
              expiration: { maxEntries: 100, maxAgeSeconds: 365 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Unhashed public files (icons, manifest): refresh in the background.
            urlPattern: ({ url }) =>
              url.origin === self.location.origin &&
              (url.pathname.startsWith("/icons/") ||
                url.pathname === "/manifest.webmanifest" ||
                url.pathname === "/favicon.ico"),
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "public-files",
              expiration: { maxEntries: 20 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
});
