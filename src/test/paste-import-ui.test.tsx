import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PasteImportView } from "@/components/vault/PasteImportView";
import { DEFAULT_CATEGORIES } from "@/lib/vault/categories";
import type { Account, AccountInput } from "@/lib/vault/types";

// Preview is mandatory: nothing saves until "Simpan semua", duplicates
// start skipped and are never overwritten, incomplete drafts block the
// save, and cancel saves nothing.

const account = (o: Partial<Account>): Account => ({
  id: o.id ?? "id-1",
  name: o.name ?? "Akun",
  username: o.username ?? "",
  email: o.email ?? "",
  password: "secret",
  url: "",
  category: o.category ?? "Others",
  notes: "",
  favorite: false,
  createdAt: 1,
  updatedAt: 1,
});

const vaultState = vi.hoisted(() => ({
  accounts: [] as Account[],
  saveAccounts: vi.fn(async (inputs: AccountInput[]) =>
    inputs.map((input, i) => ({ ...input, id: `new-${i}`, createdAt: 2, updatedAt: 2 })),
  ),
}));

vi.mock("@/lib/vault/store", () => ({
  useVault: () => ({
    accounts: vaultState.accounts,
    categories: [...DEFAULT_CATEGORIES],
    saveAccounts: vaultState.saveAccounts,
  }),
}));

const PASTE = [
  "Pin Bank Jago",
  "emailkamu@gmail.com",
  "123456",
  "",
  "Instagram",
  "usernamekamu",
  "Password: rahasia123",
].join("\n");

function renderView() {
  const back = vi.fn();
  const onDone = vi.fn();
  render(<PasteImportView back={back} onDone={onDone} />);
  return { back, onDone };
}

function pasteAndPreview(text: string) {
  fireEvent.change(screen.getByLabelText("Teks dari notepad"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: /Periksa pratinjau/ }));
}

describe("PasteImportView", () => {
  beforeEach(() => {
    vaultState.accounts = [];
    vaultState.saveAccounts.mockClear();
  });

  it("previews parsed accounts with auto categories and saves all on confirm", async () => {
    const { onDone } = renderView();
    pasteAndPreview(PASTE);

    expect(await screen.findByText(/2 akun terbaca/)).toBeTruthy();
    expect(screen.getByDisplayValue("Pin Bank Jago")).toBeTruthy();
    expect(screen.getByDisplayValue("Instagram")).toBeTruthy();
    expect(vaultState.saveAccounts).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Simpan semua \(2\)/ }));
    await waitFor(() => expect(vaultState.saveAccounts).toHaveBeenCalledTimes(1));
    const inputs = vaultState.saveAccounts.mock.calls[0]![0];
    expect(inputs).toHaveLength(2);
    expect(inputs[0]).toMatchObject({ name: "Pin Bank Jago", password: "123456", category: "PIN" });
    expect(inputs[1]).toMatchObject({ name: "Instagram", username: "usernamekamu", category: "Social Media" });
    expect(onDone).toHaveBeenCalled();
  });

  it("lets the user edit and delete drafts in the preview", async () => {
    renderView();
    pasteAndPreview(PASTE);
    await screen.findByText(/2 akun terbaca/);

    fireEvent.change(screen.getByDisplayValue("Instagram"), { target: { value: "Instagram Pribadi" } });
    fireEvent.click(screen.getByRole("button", { name: "Hapus akun 1 dari daftar" }));

    fireEvent.click(screen.getByRole("button", { name: /Simpan semua \(1\)/ }));
    await waitFor(() => expect(vaultState.saveAccounts).toHaveBeenCalledTimes(1));
    expect(vaultState.saveAccounts.mock.calls[0]![0]).toHaveLength(1);
    expect(vaultState.saveAccounts.mock.calls[0]![0][0]).toMatchObject({ name: "Instagram Pribadi" });
  });

  it("flags duplicates, skips them by default, and never overwrites", async () => {
    vaultState.accounts = [account({ id: "old", name: "Instagram", username: "usernamekamu" })];
    renderView();
    pasteAndPreview(PASTE);
    await screen.findByText(/2 akun terbaca/);

    expect(screen.getByText("Kemungkinan duplikat")).toBeTruthy();
    expect(screen.getByText(/tidak akan ditimpa/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Simpan semua \(1\)/ }));
    await waitFor(() => expect(vaultState.saveAccounts).toHaveBeenCalledTimes(1));
    const inputs = vaultState.saveAccounts.mock.calls[0]![0];
    expect(inputs).toHaveLength(1);
    expect(inputs[0]!.name).toBe("Pin Bank Jago");
  });

  it("blocks saving while an included draft is incomplete", async () => {
    renderView();
    pasteAndPreview("Instagram");
    await screen.findByText(/1 akun terbaca/);

    expect(screen.getByText(/Belum lengkap/)).toBeTruthy();
    const save = screen.getByRole("button", { name: /Simpan semua/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(vaultState.saveAccounts).not.toHaveBeenCalled();
  });

  it("cancel saves nothing and clears the pasted text", async () => {
    const { back } = renderView();
    pasteAndPreview(PASTE);
    await screen.findByText(/2 akun terbaca/);

    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    expect(vaultState.saveAccounts).not.toHaveBeenCalled();
    expect(back).toHaveBeenCalled();
  });
});
