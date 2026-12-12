// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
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

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  plugins: [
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
        globIgnores: ["**/_headers", "sw.js", "workbox-*.js"],
        // The app is a single server-rendered page, so the start page itself is precached
        // and serves as the offline shell for every navigation.
        additionalManifestEntries: [{ url: "/", revision: BUILD_ID }],
        navigateFallback: "/",
        navigateFallbackDenylist: [/^\/api\//, /^\/~oauth(?:\/|$)/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        runtimeCaching: [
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
