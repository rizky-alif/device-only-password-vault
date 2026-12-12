// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountAutosave, isAutosavable } from "@/lib/vault/autosave";
import type { Account, AccountInput } from "@/lib/vault/types";

const input = (o: Partial<AccountInput> = {}): AccountInput => ({
  name: "Instagram",
  username: "rizky.alif",
  email: "",
  password: "Sup3r-S3cret!",
  url: "",
  category: "Social Media",
  notes: "",
  favorite: false,
  ...o,
});

/** In-memory stand-in for the encrypted store APIs. */
function fakeStore() {
  const records = new Map<string, Account>();
  let seq = 0;
  const save = vi.fn(async (inp: AccountInput, existing?: Account): Promise<Account> => {
    const now = Date.now();
    const account: Account = {
      ...inp,
      name: inp.name.trim(),
      id: existing?.id ?? `id-${++seq}`,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    records.set(account.id, account);
    return account;
  });
  const remove = vi.fn(async (id: string) => {
    records.delete(id);
  });
  return { records, save, remove };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("isAutosavable", () => {
  it("requires non-empty trimmed name and non-empty password", () => {
    expect(isAutosavable(input())).toBe(true);
    expect(isAutosavable(input({ name: "  " }))).toBe(false);
    expect(isAutosavable(input({ name: "" }))).toBe(false);
    expect(isAutosavable(input({ password: "" }))).toBe(false);
    expect(isAutosavable(input({ password: " " }))).toBe(true); // password as-is
  });
});

describe("AccountAutosave", () => {
  it("never saves while name or password is empty", async () => {
    const store = fakeStore();
    const auto = new AccountAutosave(store);
    auto.update(input({ name: "" }));
    auto.update(input({ password: "" }));
    auto.update(input({ name: "   " }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.save).not.toHaveBeenCalled();
    expect(auto.status).toBe("idle");
    expect(await auto.flush()).toBeNull();
  });

  it("debounces ~1s and coalesces rapid edits into one save", async () => {
    const store = fakeStore();
    const auto = new AccountAutosave(store);
    auto.update(input({ name: "Insta" }));
    await vi.advanceTimersByTimeAsync(500);
    auto.update(input({ name: "Instagram" }));
    await vi.advanceTimersByTimeAsync(500);
    auto.update(input({ username: "rizky" }));
    await vi.advanceTimersByTimeAsync(999);
    expect(store.save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(store.save).toHaveBeenCalledTimes(1);
    expect(store.save.mock.calls[0]![0]).toMatchObject({ name: "Instagram", username: "rizky" });
    expect(auto.status).toBe("saved");
  });

  it("creates once, then updates the same id (no duplicates)", async () => {
    const store = fakeStore();
    const auto = new AccountAutosave(store);
    auto.update(input());
    await vi.advanceTimersByTimeAsync(1000);
    const id = auto.savedId;
    expect(id).toBeTruthy();
    auto.update(input({ notes: "catatan" }));
    await vi.advanceTimersByTimeAsync(1000);
    auto.update(input({ notes: "catatan 2", favorite: true }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.records.size).toBe(1);
    expect(auto.savedId).toBe(id);
    expect(store.records.get(id!)!.notes).toBe("catatan 2");
    // re-feeding the saved values is a no-op
    auto.update(input({ notes: "catatan 2", favorite: true }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.save).toHaveBeenCalledTimes(3);
  });

  it("clearing name/password after a save keeps the entry and pauses", async () => {
    const store = fakeStore();
    const auto = new AccountAutosave(store);
    auto.update(input());
    await vi.advanceTimersByTimeAsync(1000);
    auto.update(input({ password: "" }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.remove).not.toHaveBeenCalled();
    expect(store.records.size).toBe(1);
    expect(auto.status).toBe("invalid");
    // valid again -> resumes updating the same entry
    auto.update(input({ password: "Baru-123!" }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.records.size).toBe(1);
    expect([...store.records.values()][0]!.password).toBe("Baru-123!");
    expect(auto.status).toBe("saved");
  });

  it("undo of a first save removes the created entry", async () => {
    const store = fakeStore();
    const onUndo = vi.fn();
    const auto = new AccountAutosave({ ...store, onUndo });
    auto.update(input());
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.records.size).toBe(1);
    expect(await auto.undo()).toBe(true);
    expect(store.records.size).toBe(0);
    expect(auto.savedId).toBeNull();
    expect(auto.status).toBe("unsaved");
    expect(onUndo).toHaveBeenCalledWith(null);
    // same draft is not immediately re-saved...
    auto.update(input());
    await vi.advanceTimersByTimeAsync(5000);
    expect(store.records.size).toBe(0);
    // ...but the next edit re-creates it
    auto.update(input({ notes: "lagi" }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.records.size).toBe(1);
  });

  it("undo of an edit save restores the previous values", async () => {
    const store = fakeStore();
    const existing: Account = { ...input(), id: "id-1", createdAt: 1, updatedAt: 1 };
    store.records.set(existing.id, existing);
    const onUndo = vi.fn();
    const auto = new AccountAutosave({ ...store, initial: existing, onUndo });
    auto.update(input({ password: "Diganti-456!", notes: "edit" }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.records.get("id-1")!.password).toBe("Diganti-456!");
    expect(await auto.undo()).toBe(true);
    expect(store.records.get("id-1")!.password).toBe("Sup3r-S3cret!");
    expect(store.records.get("id-1")!.notes).toBe("");
    expect(onUndo).toHaveBeenCalledWith(expect.objectContaining({ password: "Sup3r-S3cret!" }));
    expect(auto.status).toBe("saved");
  });

  it("undo after continued typing reverses only the latest save", async () => {
    const store = fakeStore();
    const auto = new AccountAutosave(store);
    auto.update(input());
    await vi.advanceTimersByTimeAsync(1000);
    auto.update(input({ notes: "v2" }));
    await vi.advanceTimersByTimeAsync(1000);
    expect([...store.records.values()][0]!.notes).toBe("v2");
    expect(await auto.undo()).toBe(true);
    expect(store.records.size).toBe(1); // back to v1, not deleted
    expect([...store.records.values()][0]!.notes).toBe("");
  });

  it("flush saves a pending valid draft immediately (close/unmount)", async () => {
    const store = fakeStore();
    const auto = new AccountAutosave(store);
    auto.update(input());
    const saved = await auto.flush();
    expect(saved?.name).toBe("Instagram");
    expect(store.records.size).toBe(1);
    expect(auto.status).toBe("saved");
  });

  it("dispose flushes pending, and invalid drafts are discarded", async () => {
    const store = fakeStore();
    const auto = new AccountAutosave(store);
    auto.update(input());
    await auto.dispose();
    expect(store.records.size).toBe(1);

    const store2 = fakeStore();
    const auto2 = new AccountAutosave(store2);
    auto2.update(input({ password: "" }));
    await auto2.dispose();
    expect(store2.save).not.toHaveBeenCalled();
    expect(store2.records.size).toBe(0);
  });

  it("surfaces save errors and retries on the next change", async () => {
    const store = fakeStore();
    const onError = vi.fn();
    store.save.mockRejectedValueOnce(new Error("disk full"));
    const auto = new AccountAutosave({ ...store, onError });
    auto.update(input());
    await vi.advanceTimersByTimeAsync(1000);
    expect(auto.status).toBe("error");
    expect(onError).toHaveBeenCalledTimes(1);
    expect(store.records.size).toBe(0);
    auto.update(input({ notes: "coba lagi" }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(auto.status).toBe("saved");
    expect(store.records.size).toBe(1);
  });
});
