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
      // Static files are served from dist/client; writing the worker anywhere else means /sw.js 404s.
      outDir: "dist/client",
      registerType: "autoUpdate",
      injectRegister: null,
      manifest: false,
      devOptions: { enabled: false },
      workbox: {
        globDirectory: "dist/client",
        globPatterns: ["**/*.{js,css,woff,woff2,png,svg,ico,webmanifest}"],
        globIgnores: ["**/_headers", "sw.js", "workbox-*.js"],
        // The app is a single server-rendered page, so the start page itself is precached.
        additionalManifestEntries: [{ url: "/", revision: BUILD_ID }],
        navigateFallback: null,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        runtimeCaching: [
          {
            // HTML pages: always try the network first; offline, use the last copy or the
            // precached start page.
            urlPattern: ({ request, url }) =>
              request.mode === "navigate" &&
              url.origin === self.location.origin &&
              !url.pathname.startsWith("/~oauth") &&
              !url.pathname.startsWith("/api/"),
            handler: "NetworkFirst",
            options: {
              cacheName: "pages",
              networkTimeoutSeconds: 3,
              expiration: { maxEntries: 5 },
              precacheFallback: { fallbackURL: "/" },
            },
          },
        ],
      },
    }),
  ],
});
