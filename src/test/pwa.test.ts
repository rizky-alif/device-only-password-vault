import { describe, expect, it } from "vitest";

import { isRefusedHost, shouldReloadOnControllerChange, UPDATE_CHECK_INTERVAL_MS } from "@/lib/pwa";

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
