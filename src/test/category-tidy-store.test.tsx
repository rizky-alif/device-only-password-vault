import "fake-indexeddb/auto";

import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { planCategoryTidy } from "@/lib/vault/categories";
import { __resetDbForTests, readBackupState, wipeVault } from "@/lib/vault/db";
import { useVault, VaultProvider } from "@/lib/vault/store";

// Applying a confirmed tidy preview goes through the encrypted store and
// marks the backup as changed, so the backup reminder comes back.

type Ctx = ReturnType<typeof useVault>;
let ctx: Ctx | null = null;

function Probe() {
  ctx = useVault();
  return null;
}

beforeEach(async () => {
  ctx = null;
  __resetDbForTests();
  await wipeVault();
});

describe("applyCategoryTidy", () => {
  it("moves the entry, keeps the empty custom category, marks backup changed", async () => {
    render(
      <VaultProvider>
        <Probe />
      </VaultProvider>,
    );
    await waitFor(() => expect(ctx?.status).toBe("setup"));

    await act(async () => {
      await ctx!.setup("correct horse battery staple 42!");
    });
    await act(async () => {
      await ctx!.addCategory("Wallet");
      await ctx!.saveAccount({
        name: "Akun Bank Jago Syariah",
        username: "",
        email: "",
        password: "secret",
        url: "",
        category: "Wallet",
        notes: "",
        favorite: false,
      });
      await ctx!.saveAccount({
        name: "Pin Shopee",
        username: "",
        email: "",
        password: "123456",
        url: "",
        category: "PIN",
        notes: "",
        favorite: false,
      });
      await ctx!.markBackupDone(Date.now());
    });
    expect(ctx!.backupState.changedSinceBackup).toBe(false);

    const plan = planCategoryTidy(ctx!.accounts);
    expect(plan).toHaveLength(1);

    let moved = 0;
    await act(async () => {
      moved = await ctx!.applyCategoryTidy(plan);
    });

    expect(moved).toBe(1);
    expect(ctx!.accounts.find((a) => a.name === "Akun Bank Jago Syariah")?.category).toBe(
      "Banking",
    );
    expect(ctx!.accounts.find((a) => a.name === "Pin Shopee")?.category).toBe("PIN");
    // The now-empty custom category is kept for the user to delete manually.
    expect(ctx!.categories).toContain("Wallet");
    expect(ctx!.backupState.changedSinceBackup).toBe(true);
    expect((await readBackupState())?.changedSinceBackup).toBe(true);
  }, 30_000);
});
