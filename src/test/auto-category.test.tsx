import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AccountForm } from "@/components/vault/AccountForm";
import { DEFAULT_CATEGORIES, suggestCategory } from "@/lib/vault/categories";
import type { Account } from "@/lib/vault/types";

// Kategori otomatis: local rules classify a new entry from its name/URL.
// PIN beats the service it belongs to, e-wallet brands beat shopping,
// a manual category pick locks auto-suggestion off, and existing entries
// being edited never change category by themselves.

const vaultState = vi.hoisted(() => ({ accounts: [] as Account[] }));

vi.mock("@/lib/vault/store", () => ({
  useVault: () => ({
    accounts: vaultState.accounts,
    categories: [...DEFAULT_CATEGORIES],
    saveAccount: vi.fn(async (input: object, existing?: Account) => ({
      ...input,
      id: existing?.id ?? "new-id",
      createdAt: existing?.createdAt ?? 1,
      updatedAt: 2,
    })),
    deleteAccount: vi.fn(async () => {}),
  }),
}));

describe("suggestCategory", () => {
  it("PIN wins over bank and e-wallet brands", () => {
    expect(suggestCategory("Pin Bank Jago")).toBe("PIN");
    expect(suggestCategory("PIN DANA")).toBe("PIN");
    expect(suggestCategory("Pin ATM BRI")).toBe("PIN");
    expect(suggestCategory("pin ovo")).toBe("PIN");
  });

  it("recognises e-wallets, including ShopeePay over Shopee", () => {
    expect(suggestCategory("DANA")).toBe("E-Wallet");
    expect(suggestCategory("OVO")).toBe("E-Wallet");
    expect(suggestCategory("GoPay")).toBe("E-Wallet");
    expect(suggestCategory("ShopeePay")).toBe("E-Wallet");
    expect(suggestCategory("LinkAja")).toBe("E-Wallet");
    expect(suggestCategory("Dompet Digital")).toBe("E-Wallet");
    expect(suggestCategory("Shopee")).toBe("Shopping");
  });

  it("recognises banks and m-banking", () => {
    expect(suggestCategory("Bank Jago")).toBe("Banking");
    expect(suggestCategory("BCA")).toBe("Banking");
    expect(suggestCategory("BRImo")).toBe("Banking");
    expect(suggestCategory("Livin Mandiri")).toBe("Banking");
    expect(suggestCategory("M-Banking BNI")).toBe("Banking");
    expect(suggestCategory("SeaBank")).toBe("Banking");
    // "dana" inside Danamon must not make it an e-wallet.
    expect(suggestCategory("Danamon")).toBe("Banking");
  });

  it("keeps recognising the older categories", () => {
    expect(suggestCategory("Gmail")).toBe("Email");
    expect(suggestCategory("Instagram")).toBe("Social Media");
    expect(suggestCategory("WhatsApp")).toBe("Social Media");
    expect(suggestCategory("GitHub")).toBe("Development");
    expect(suggestCategory("Lovable")).toBe("Development");
    expect(suggestCategory("Roblox")).toBe("Gaming");
    expect(suggestCategory("Tokopedia")).toBe("Shopping");
    expect(suggestCategory("Mentari UNPAM")).toBe("Education");
    expect(suggestCategory("Netflix")).toBe("Entertainment");
    expect(suggestCategory("Akun Kantor")).toBe("Work");
  });

  it("uses the URL too, and falls back to Others", () => {
    expect(suggestCategory("Akun utama", "dana.id")).toBe("E-Wallet");
    expect(suggestCategory("Login", "instagram.com")).toBe("Social Media");
    expect(suggestCategory("Sesuatu yang asing")).toBe("Others");
    expect(suggestCategory("")).toBe("Others");
  });

  it("word boundaries keep short brands out of unrelated words", () => {
    expect(suggestCategory("Pinterest")).toBe("Social Media");
    expect(suggestCategory("Pintu")).toBe("Others");
    expect(suggestCategory("Blibli")).toBe("Shopping");
    expect(suggestCategory("Bristol")).toBe("Others");
  });
});

describe("AccountForm kategori otomatis", () => {
  beforeEach(() => {
    vaultState.accounts = [];
    // Radix Select needs these in jsdom.
    HTMLElement.prototype.hasPointerCapture = () => false;
    HTMLElement.prototype.setPointerCapture = () => {};
    HTMLElement.prototype.releasePointerCapture = () => {};
    HTMLElement.prototype.scrollIntoView = () => {};
  });

  const categoryTrigger = () => document.getElementById("f-cat")!;

  it("new entry: category follows the typed name and shows Otomatis", () => {
    render(<AccountForm back={() => {}} onSaved={() => {}} />);
    const name = screen.getByLabelText(/Account Name/);
    fireEvent.change(name, { target: { value: "Pin Bank Jago" } });
    expect(categoryTrigger().textContent).toContain("PIN");
    expect(screen.getByText("Otomatis")).toBeTruthy();
    fireEvent.change(name, { target: { value: "DANA" } });
    expect(categoryTrigger().textContent).toContain("E-Wallet");
    fireEvent.change(name, { target: { value: "Bank Jago" } });
    expect(categoryTrigger().textContent).toContain("Banking");
  });

  it("manual pick locks auto-suggestion off for that entry", async () => {
    render(<AccountForm back={() => {}} onSaved={() => {}} />);
    const name = screen.getByLabelText(/Account Name/);
    fireEvent.change(name, { target: { value: "DANA" } });
    expect(categoryTrigger().textContent).toContain("E-Wallet");

    fireEvent.keyDown(categoryTrigger(), { key: "ArrowDown" });
    const work = await screen.findByRole("option", { name: /Work/ });
    fireEvent.click(work);
    expect(categoryTrigger().textContent).toContain("Work");
    expect(screen.queryByText("Otomatis")).toBeNull();

    // Typing a name that would classify elsewhere no longer moves it.
    fireEvent.change(name, { target: { value: "Pin Bank Jago" } });
    expect(categoryTrigger().textContent).toContain("Work");
  });

  it("existing entry being edited never changes category by itself", () => {
    vaultState.accounts = [
      {
        id: "1",
        name: "Bank Jago",
        username: "",
        email: "",
        password: "secret",
        url: "",
        category: "Others",
        notes: "",
        favorite: false,
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    render(<AccountForm id="1" back={() => {}} onSaved={() => {}} />);
    fireEvent.change(screen.getByLabelText(/Account Name/), {
      target: { value: "Pin DANA" },
    });
    expect(categoryTrigger().textContent).toContain("Others");
    expect(screen.queryByText("Otomatis")).toBeNull();
  });
});
