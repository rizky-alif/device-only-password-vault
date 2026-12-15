import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isRefusedHost,
  promoteWaitingWorker,
  setupServiceWorker,
  shouldReloadOnControllerChange,
  UPDATE_CHECK_INTERVAL_MS,
} from "@/lib/pwa";

// The worker must register on the published app (or it can never open
// offline) and must stay off Lovable preview/dev hosts (stale previews).
describe("isRefusedHost", () => {
  it("allows the published app host", () => {
    expect(isRefusedHost("vault.lovable.app")).toBe(false);
    expect(isRefusedHost("my-password-vault.lovable.app")).toBe(false);
    expect(isRefusedHost("vault.example.com")).toBe(false);
    expect(isRefusedHost("localhost")).toBe(false);
  });

  it("refuses Lovable preview hosts", () => {
    expect(isRefusedHost("id-preview--58727ef8-622f-4d78-b490-0eb4335f8823.lovable.app")).toBe(
      true,
    );
    expect(isRefusedHost("preview-abc--my-app.lovable.app")).toBe(true);
    expect(isRefusedHost("id-preview--my-app.gpt-eng.com")).toBe(true);
    expect(isRefusedHost("project--58727ef8-622f-4d78-b490-0eb4335f8823-dev.lovable.app")).toBe(
      true,
    );
  });

  it("refuses Lovable dev domains", () => {
    expect(isRefusedHost("lovableproject.com")).toBe(true);
    expect(isRefusedHost("abc.lovableproject.com")).toBe(true);
    expect(isRefusedHost("abc.lovableproject-dev.com")).toBe(true);
    expect(isRefusedHost("beta.lovable.dev")).toBe(true);
  });
});

// A published update must reach the installed app on its own: the new
// worker (skipWaiting + clientsClaim) takes control, and the page reloads
// once to show it. First install must not reload (page is already newest),
// and a second controllerchange must not loop.
describe("shouldReloadOnControllerChange", () => {
  it("reloads when a new worker takes over an already-controlled page", () => {
    expect(shouldReloadOnControllerChange(true, false)).toBe(true);
  });

  it("does not reload on first install", () => {
    expect(shouldReloadOnControllerChange(false, false)).toBe(false);
  });

  it("never reloads twice", () => {
    expect(shouldReloadOnControllerChange(true, true)).toBe(false);
    expect(shouldReloadOnControllerChange(false, true)).toBe(false);
  });

  it("re-checks for updates hourly while the app stays open", () => {
    expect(UPDATE_CHECK_INTERVAL_MS).toBe(60 * 60 * 1000);
  });
});

// Registration itself: /sw.js directly with updateViaCache "none" (so a
// publish is never masked by the HTTP cache), an immediate update check,
// and the ?sw=off escape hatch refusing to register at all.
describe("setupServiceWorker", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
    // @ts-expect-error test cleanup of the stubbed API
    delete navigator.serviceWorker;
  });

  function stubServiceWorker() {
    const update = vi.fn(async () => {});
    const registration = { active: {}, waiting: null, installing: null, update, addEventListener: vi.fn() };
    const register = vi.fn(async () => registration);
    const getRegistrations = vi.fn(async () => []);
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        controller: null,
        register,
        getRegistrations,
        addEventListener: vi.fn(),
        ready: Promise.resolve(registration),
      },
    });
    return { register, getRegistrations, update };
  }

  it("registers /sw.js with updateViaCache none and checks for updates", async () => {
    vi.stubEnv("PROD", true);
    const { register, update } = stubServiceWorker();
    await setupServiceWorker();
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });
    expect(update).toHaveBeenCalled();
  });

  it("does not register with ?sw=off", async () => {
    vi.stubEnv("PROD", true);
    window.history.replaceState(null, "", "/?sw=off");
    const { register, getRegistrations } = stubServiceWorker();
    await setupServiceWorker();
    expect(register).not.toHaveBeenCalled();
    expect(getRegistrations).toHaveBeenCalled();
  });
});

// A worker stuck in "waiting" behind the controlling worker must be
// promoted immediately (2026-12-15: a published fix kept showing the
// old version on the phone until ?sw=off was used). First install has
// no controller and must not be promoted/reloaded.
describe("promoteWaitingWorker", () => {
  it("posts SKIP_WAITING to a waiting worker when a controller exists", () => {
    const postMessage = vi.fn();
    const sent = promoteWaitingWorker(
      { waiting: { postMessage } as unknown as ServiceWorker },
      true,
    );
    expect(sent).toBe(true);
    expect(postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
  });

  it("does nothing on first install (no controller)", () => {
    const postMessage = vi.fn();
    const sent = promoteWaitingWorker(
      { waiting: { postMessage } as unknown as ServiceWorker },
      false,
    );
    expect(sent).toBe(false);
    expect(postMessage).not.toHaveBeenCalled();
  });

  it("does nothing when no worker is waiting", () => {
    expect(promoteWaitingWorker({ waiting: null }, true)).toBe(false);
  });
});
