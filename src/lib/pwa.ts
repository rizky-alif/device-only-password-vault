/**
 * The only place that registers the app's service worker (/sw.js).
 * Registration is refused in dev, iframes and Lovable preview hosts; in those
 * contexts any stale registration of our worker is removed instead.
 *
 * Registration failures are surfaced (console + toast), never swallowed:
 * silently ignoring them is how the app ended up requiring internet with no
 * hint why — Chrome just showed its own "you are offline" page.
 */
const SW_PATH = "/sw.js";
/** How often an open app re-checks for a published update. */
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Reload only when a NEW worker takes over a page an older worker already
 * controlled (a published update). Never on first install (no controller
 * yet — the page is already the newest version) and never twice, so a
 * controllerchange loop cannot reload the app forever.
 */
export function shouldReloadOnControllerChange(
  hadController: boolean,
  alreadyReloaded: boolean,
): boolean {
  return hadController && !alreadyReloaded;
}

/**
 * Promote a worker that finished installing but is stuck in "waiting"
 * behind the worker controlling this page. The generated worker calls
 * skipWaiting() itself, so this should never be needed — but on
 * 2026-12-15 a published fix kept showing the old version on the
 * user's phone (new version visible via ?sw=off, old version back from
 * the installed icon), so the page now actively releases a waiting
 * worker instead of depending on every client being closed. Only
 * promote when an older worker controls the page: on first install
 * there is nothing to replace and no reload should happen. The
 * SKIP_WAITING listener lives in public/sw-skip-waiting.js, imported
 * into the generated worker (see vite.config.ts). Returns whether a
 * promotion message was sent.
 */
export function promoteWaitingWorker(
  registration: Pick<ServiceWorkerRegistration, "waiting">,
  hasController: boolean,
): boolean {
  if (!hasController || !registration.waiting) return false;
  registration.waiting.postMessage({ type: "SKIP_WAITING" });
  return true;
}
const PROJECT_ID = "58727ef8-622f-4d78-b490-0eb4335f8823";
const PREVIEW_LABEL = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/;
const PREVIEW_SUFFIXES = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"];

/** True for Lovable preview/dev hosts, where the worker must not register. */
export function isRefusedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  const label = host.split(".")[0] ?? "";
  if (PREVIEW_SUFFIXES.some((s) => host.endsWith(s))) {
    if (PREVIEW_LABEL.test(label)) return true;
    if (label === `project--${PROJECT_ID}-dev`) return true;
  }
  const domainMatch = (d: string) => host === d || host.endsWith(`.${d}`);
  return (
    domainMatch("lovableproject.com") ||
    domainMatch("lovableproject-dev.com") ||
    domainMatch("beta.lovable.dev")
  );
}

function isRefusedContext(): boolean {
  if (!import.meta.env.PROD) return true;
  let inIframe = true;
  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }
  if (inIframe) return true;
  if (isRefusedHost(window.location.hostname)) return true;
  if (new URLSearchParams(window.location.search).get("sw") === "off") return true;
  return false;
}

async function unregisterOurWorker() {
  if (!("serviceWorker" in navigator)) return;
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.all(
    regs
      .filter((r) =>
        [r.active, r.waiting, r.installing].some(
          (w) => w && new URL(w.scriptURL).pathname === SW_PATH,
        ),
      )
      .map((r) => r.unregister()),
  );
}

function reportOfflineSetupFailure(error: unknown) {
  console.error("[vault] Offline setup failed; the app will need internet:", error);
  void import("sonner")
    .then(({ toast }) =>
      toast.error("Offline mode could not be set up", {
        description: "The vault will need internet until this is fixed. Your data is unchanged.",
      }),
    )
    .catch(() => {
      /* the console error above is the fallback signal */
    });
}

export async function setupServiceWorker() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    if (isRefusedContext()) {
      await unregisterOurWorker();
      return;
    }
    // Register directly instead of via virtual:pwa-register: that helper
    // cannot pass updateViaCache, so the browser may answer update checks
    // from its HTTP cache and the installed app keeps running an old
    // version for hours after a publish (observed 2026-12-12: reopening
    // the PWA repeatedly never picked up the new release). With
    // updateViaCache "none" every check fetches /sw.js fresh. Clearing
    // site data to force an update is NOT an option here — it deletes
    // the vault itself.
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!shouldReloadOnControllerChange(hadController, reloading)) return;
      reloading = true;
      window.location.reload();
    });

    const registration = await navigator.serviceWorker.register(SW_PATH, {
      scope: "/",
      updateViaCache: "none",
    });

    // Release a worker that is already waiting behind the current one
    // (published update installed on an earlier visit but never took
    // over), and do the same for any update found from now on as soon
    // as it finishes installing. The controllerchange handler above
    // then reloads this page exactly once onto the new version.
    promoteWaitingWorker(registration, hadController);
    registration.addEventListener("updatefound", () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (installing.state === "installed") {
          promoteWaitingWorker(registration, Boolean(navigator.serviceWorker.controller));
        }
      });
    });

    if (!registration.active) {
      // First install: announce once the worker is active and the app
      // can open offline. Returning visits already have an active worker.
      void navigator.serviceWorker.ready.then(() => {
        void import("sonner").then(({ toast }) =>
          toast.success("Ready to use offline", {
            description: "The vault now opens even without internet.",
          }),
        );
      });
    }

    // Actively look for published updates instead of waiting for the
    // browser's throttled schedule: on load, whenever the app comes back
    // to the foreground, when connectivity returns, and hourly while it
    // stays open. A failed check is normal while offline, so it is
    // logged, never toasted. After each check, release any worker left
    // waiting so the update applies without closing the app.
    const checkForUpdate = () => {
      registration
        .update()
        .then(() => {
          promoteWaitingWorker(registration, Boolean(navigator.serviceWorker.controller));
        })
        .catch((error: unknown) => {
          console.warn("[vault] Service worker update check failed:", error);
        });
    };
    checkForUpdate();
    // The first check can race the network coming up when the installed
    // app is resumed, or a publish still propagating; re-check shortly
    // after load so a just-published version lands on this visit, not
    // the next one.
    window.setTimeout(checkForUpdate, 5_000);
    window.setTimeout(checkForUpdate, 30_000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") checkForUpdate();
    });
    window.addEventListener("online", checkForUpdate);
    window.addEventListener("pageshow", checkForUpdate);
    window.setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
  } catch (error) {
    reportOfflineSetupFailure(error);
  }
}
