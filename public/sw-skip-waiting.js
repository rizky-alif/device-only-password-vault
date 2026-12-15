// Loaded into the generated service worker via workbox `importScripts`
// (see vite.config.ts). The generated worker already calls
// self.skipWaiting() + clientsClaim(), so a new version normally takes
// over immediately. This listener is the belt-and-braces path: if a
// worker ever does end up in the "waiting" state (e.g. installed while
// an older worker still controlled the installed app, as observed on
// the user's phone on 2026-12-15 when a published layout fix kept
// showing the old version), the page can promote it right away by
// posting { type: "SKIP_WAITING" } instead of waiting for every tab /
// the installed app to be closed. It never touches caches or
// IndexedDB — vault data is not reachable from here.
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});
