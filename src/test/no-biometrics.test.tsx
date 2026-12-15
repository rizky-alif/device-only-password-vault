import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { QuickUnlockSettings } from "@/components/vault/QuickUnlockSettings";
import { UnlockScreen } from "@/components/vault/UnlockScreen";

// Biometric unlock was removed entirely on 2026-12-15 at the user's request
// (the fingerprint sensor on his Samsung A16 no longer reads; the 6-digit
// PIN is enough). Quick unlock is PIN-only: neither Settings nor the lock
// screen may offer biometrics again.

vi.mock("@/lib/vault/store", () => ({
  useVault: () => ({
    quick: { pinEnabled: true, pinLocked: false, pinAttemptsLeft: 5 },
    lockReason: null,
    unlock: vi.fn(async () => {}),
    unlockWithPin: vi.fn(async () => {}),
    resetPin: vi.fn(async () => {}),
    setPin: vi.fn(async () => {}),
    removePin: vi.fn(async () => {}),
    wipe: vi.fn(async () => {}),
  }),
}));

describe("no biometric unlock anywhere", () => {
  it("Settings quick unlock shows PIN only", () => {
    render(<QuickUnlockSettings />);
    expect(screen.getByText("6-digit PIN")).toBeTruthy();
    expect(screen.queryByText(/biometric/i)).toBeNull();
    expect(screen.queryByText(/fingerprint/i)).toBeNull();
    expect(screen.queryByText(/face unlock/i)).toBeNull();
  });

  it("lock screen offers PIN / Master Password only", () => {
    render(<UnlockScreen />);
    expect(screen.getByText(/Enter your 6-digit PIN/)).toBeTruthy();
    expect(screen.queryByText(/biometric/i)).toBeNull();
    expect(screen.queryByText(/fingerprint/i)).toBeNull();
  });
});
