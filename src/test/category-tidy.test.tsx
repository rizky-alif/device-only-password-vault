import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CategoriesView } from "@/components/vault/CategoriesView";
import { DEFAULT_CATEGORIES, planCategoryTidy } from "@/lib/vault/categories";
import type { Account } from "@/lib/vault/types";

// "Rapikan kategori": existing entries are only ever recategorised from a
// preview the user confirms. The plan proposes clear improvements only —
// never into "Others", never for entries already in the right category.

const account = (o: Partial<Account>): Account => ({
  id: o.id ?? "id-1",
  name: o.name ?? "Akun",
  username: "",
  email: "",
  password: "secret",
  url: o.url ?? "",
  category: o.category ?? "Others",
  notes: "",
  favorite: false,
  createdAt: 1,
  updatedAt: 1,
});

const ALIF_ACCOUNTS: Account[] = [
  account({ id: "a1", name: "Pin Shopee", category: "PIN" }),
  account({ id: "a2", name: "Pin Bank Jago Syariah", category: "PIN" }),
  account({ id: "a3", name: "Akun Bank Jago Syariah", category: "Wallet" }),
  account({ id: "a4", name: "Catatan Aneh XYZ", category: "Work" }),
  account({ id: "a5", name: "DANA", category: "E-Wallet" }),
];

const vaultState = vi.hoisted(() => ({
  accounts: [] as Account[],
  applyCategoryTidy: vi.fn(async () => 1),
}));

vi.mock("@/lib/vault/store", () => ({
  useVault: () => ({
    accounts: vaultState.accounts,
    categories: [...DEFAULT_CATEGORIES, "Wallet"],
    addCategory: vi.fn(async () => {}),
    removeCategory: vi.fn(async () => {}),
    applyCategoryTidy: vaultState.applyCategoryTidy,
  }),
}));

describe("planCategoryTidy", () => {
  it("proposes Wallet -> Banking for the bank account and nothing else", () => {
    expect(planCategoryTidy(ALIF_ACCOUNTS)).toEqual([
      { accountId: "a3", name: "Akun Bank Jago Syariah", from: "Wallet", to: "Banking" },
    ]);
  });

  it("never proposes moving an unrecognised account into Others", () => {
    const plan = planCategoryTidy([account({ name: "Catatan Aneh XYZ", category: "Work" })]);
    expect(plan).toEqual([]);
  });

  it("does not propose entries already in the suggested category", () => {
    const plan = planCategoryTidy([
      account({ id: "x1", name: "Pin DANA", category: "PIN" }),
      account({ id: "x2", name: "Gmail", category: "email" }),
    ]);
    expect(plan).toEqual([]);
  });
});

describe("CategoriesView rapikan kategori", () => {
  beforeEach(() => {
    vaultState.accounts = ALIF_ACCOUNTS;
    vaultState.applyCategoryTidy.mockClear();
  });

  it("shows a preview and cancelling changes nothing", async () => {
    render(<CategoriesView navigate={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Rapikan kategori/ }));

    expect(await screen.findByText("Rapikan kategori?")).toBeTruthy();
    expect(screen.getByText("Akun Bank Jago Syariah")).toBeTruthy();
    expect(screen.getByText("Wallet", { selector: "span" })).toBeTruthy();
    expect(screen.getByText("Banking", { selector: "span" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(vaultState.applyCategoryTidy).not.toHaveBeenCalled();
  });

  it("applies only after the user confirms the preview", async () => {
    render(<CategoriesView navigate={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Rapikan kategori/ }));
    await screen.findByText("Rapikan kategori?");

    fireEvent.click(screen.getByRole("button", { name: /Terapkan \(1\)/ }));
    expect(vaultState.applyCategoryTidy).toHaveBeenCalledTimes(1);
    expect(vaultState.applyCategoryTidy).toHaveBeenCalledWith([
      { accountId: "a3", name: "Akun Bank Jago Syariah", from: "Wallet", to: "Banking" },
    ]);
  });
});
