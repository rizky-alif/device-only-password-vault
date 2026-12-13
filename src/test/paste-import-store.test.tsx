import "fake-indexeddb/auto";

import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { __resetDbForTests, readBackupState, wipeVault } from "@/lib/vault/db";
import { parsePastedAccounts } from "@/lib/vault/paste-import";
import { useVault, VaultProvider } from "@/lib/vault/store";

// Confirmed paste-import drafts are saved through the encrypted store as
// new entries (existing accounts are never overwritten) and the backup
// reminder comes back.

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

describe("saveAccounts (Tambah dari teks)", () => {
  it("saves parsed drafts as new encrypted entries and marks backup changed", async () => {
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
      await ctx!.saveAccount({
        name: "Instagram",
        username: "usernamekamu",
        email: "",
        password: "password-lama",
        url: "",
        category: "Social Media",
        notes: "",
        favorite: false,
      });
      await ctx!.markBackupDone(Date.now());
    });
    expect(ctx!.backupState.changedSinceBackup).toBe(false);

    const drafts = parsePastedAccounts(
      "Pin Bank Jago\nemailkamu@gmail.com\n123456\n\nAkun DANA\nEmail: emailkamu@gmail.com\nPIN: 654321",
    );
    let savedCount = 0;
    await act(async () => {
      const saved = await ctx!.saveAccounts(
        drafts.map(({ warnings: _w, pinLabel: _p, ...input }) => input),
      );
      savedCount = saved.length;
    });

    expect(savedCount).toBe(2);
    expect(ctx!.accounts).toHaveLength(3);
    expect(ctx!.accounts.find((a) => a.name === "Pin Bank Jago")).toMatchObject({
      password: "123456",
      category: "PIN",
    });
    expect(ctx!.accounts.find((a) => a.name === "Akun DANA")).toMatchObject({
      password: "654321",
      category: "PIN",
    });
    // The pre-existing entry is untouched.
    expect(ctx!.accounts.find((a) => a.name === "Instagram")?.password).toBe("password-lama");
    expect(ctx!.backupState.changedSinceBackup).toBe(true);
    expect((await readBackupState())?.changedSinceBackup).toBe(true);
  }, 30_000);
});
