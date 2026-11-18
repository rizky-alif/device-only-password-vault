/**
 * The only place that registers the app's service worker (/sw.js).
 * Registration is refused in dev, iframes and Lovable preview hosts; in those
 * contexts any stale registration of our worker is removed instead.
 */
const SW_PATH = "/sw.js";
const PROJECT_ID = "58727ef8-622f-4d78-b490-0eb4335f8823";
const PREVIEW_LABEL = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/;
const PREVIEW_SUFFIXES = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"];

function isRefusedContext(): boolean {
  if (!import.meta.env.PROD) return true;
  let inIframe = true;
  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }
  if (inIframe) return true;
  const host = window.location.hostname.toLowerCase();
  const label = host.split(".")[0] ?? "";
  if (PREVIEW_SUFFIXES.some((s) => host.endsWith(s))) {
    if (PREVIEW_LABEL.test(label)) return true;
    if (label === `project--${PROJECT_ID}-dev`) return true;
  }
  const domainMatch = (d: string) => host === d || host.endsWith(`.${d}`);
  if (domainMatch("lovableproject.com") || domainMatch("lovableproject-dev.com") || domainMatch("beta.lovable.dev")) {
    return true;
  }
  if (new URLSearchParams(window.location.search).get("sw") === "off") return true;
  return false;
}

async function unregisterOurWorker() {
  if (!("serviceWorker" in navigator)) return;
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.all(
    regs
      .filter((r) => [r.active, r.waiting, r.installing].some((w) => w && new URL(w.scriptURL).pathname === SW_PATH))
      .map((r) => r.unregister()),
  );
}

/** Make sure the start page is in the offline page cache right after install. */
async function warmStartPage() {
  try {
    const cache = await caches.open("pages");
    if (!(await cache.match("/"))) await cache.add(new Request("/", { credentials: "same-origin" }));
  } catch {
    /* best effort */
  }
}

export async function setupServiceWorker() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    if (isRefusedContext()) {
      await unregisterOurWorker();
      return;
    }
    const { registerSW } = await import("virtual:pwa-register");
    registerSW({
      immediate: true,
      onRegisteredSW: () => {
        void navigator.serviceWorker.ready.then(warmStartPage);
      },
    });
  } catch {
    /* offline support is optional; the app works without it */
  }
}
