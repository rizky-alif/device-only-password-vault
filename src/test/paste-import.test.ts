import { describe, expect, it } from "vitest";

import { findDuplicate, parsePastedAccounts } from "@/lib/vault/paste-import";
import type { Account } from "@/lib/vault/types";

// "Tambah dari teks": pasted notepad text is parsed locally into drafts
// for a mandatory preview. Nothing here may send, log, or store raw text.

describe("parsePastedAccounts", () => {
  it("parses an unlabelled PIN block", () => {
    const [d] = parsePastedAccounts("Pin Bank Jago\nemailkamu@gmail.com\n123456");
    expect(d).toMatchObject({
      name: "Pin Bank Jago",
      email: "emailkamu@gmail.com",
      password: "123456",
      category: "PIN",
    });
  });

  it("parses labelled fields and a labelled PIN wins over the e-wallet name", () => {
    const [d] = parsePastedAccounts("Akun DANA\nEmail: emailkamu@gmail.com\nPIN: 123456");
    expect(d).toMatchObject({
      name: "Akun DANA",
      email: "emailkamu@gmail.com",
      password: "123456",
      category: "PIN",
      pinLabel: true,
    });
  });

  it("parses username + labelled password", () => {
    const [d] = parsePastedAccounts("Instagram\nusernamekamu\nPassword: rahasia123");
    expect(d).toMatchObject({
      name: "Instagram",
      username: "usernamekamu",
      password: "rahasia123",
      category: "Social Media",
    });
  });

  it("parses several blocks in one paste, split by blank lines and ---", () => {
    const drafts = parsePastedAccounts(
      [
        "Pin Bank Jago",
        "emailkamu@gmail.com",
        "123456",
        "",
        "Akun Bank Jago",
        "Email: emailkamu@gmail.com",
        "Password: rahasia123",
        "---",
        "DANA",
        "081234567890",
        "654321",
      ].join("\n"),
    );
    expect(drafts).toHaveLength(3);
    expect(drafts.map((d) => d.category)).toEqual(["PIN", "Banking", "E-Wallet"]);
    expect(drafts[2]).toMatchObject({ username: "081234567890", password: "654321" });
  });

  it("parses compact one-line entries, with spaces and with separators", () => {
    const drafts = parsePastedAccounts(
      "Instagram emailkamu@gmail.com rahasia123\nBank Jago | emailkamu@gmail.com | rahasia456\nDANA, 081234567890, 654321",
    );
    expect(drafts).toHaveLength(3);
    expect(drafts[0]).toMatchObject({
      name: "Instagram",
      email: "emailkamu@gmail.com",
      password: "rahasia123",
      category: "Social Media",
    });
    expect(drafts[1]).toMatchObject({ name: "Bank Jago", password: "rahasia456", category: "Banking" });
    expect(drafts[2]).toMatchObject({ name: "DANA", username: "081234567890", category: "E-Wallet" });
  });

  it("supports Indonesian labels with = and a URL line", () => {
    const [d] = parsePastedAccounts(
      "Nama = GitHub\nUsername = rizky\nSandi = rahasia123\nWebsite = github.com\nCatatan = akun utama",
    );
    expect(d).toMatchObject({
      name: "GitHub",
      username: "rizky",
      password: "rahasia123",
      url: "github.com",
      notes: "akun utama",
      category: "Development",
    });
  });

  it("keeps unrecognised lines in notes with a warning instead of dropping them", () => {
    const [d] = parsePastedAccounts(
      "Instagram\nusernamekamu\nrahasia123\njangan lupa ganti tiap bulan ya",
    );
    expect(d!.password).toBe("rahasia123");
    expect(d!.notes).toContain("jangan lupa ganti tiap bulan ya");
    expect(d!.warnings.join(" ")).toContain("tidak dikenali");
  });

  it("flags incomplete drafts", () => {
    const [d] = parsePastedAccounts("Instagram");
    expect(d!.name).toBe("Instagram");
    expect(d!.password).toBe("");
    expect(d!.warnings.join(" ")).toContain("Password/PIN kosong");
  });

  it("returns nothing for empty text", () => {
    expect(parsePastedAccounts("  \n\n---\n")).toEqual([]);
  });
});

describe("findDuplicate", () => {
  const existing: Account[] = [
    {
      id: "a1",
      name: "Instagram",
      username: "usernamekamu",
      email: "",
      password: "lama",
      url: "",
      category: "Social Media",
      notes: "",
      favorite: false,
      createdAt: 1,
      updatedAt: 1,
    },
  ];

  it("matches same name + username, case-insensitively", () => {
    expect(
      findDuplicate({ name: "instagram", username: "UsernameKamu", email: "" }, existing)?.id,
    ).toBe("a1");
  });

  it("does not match a different username or an incomplete draft", () => {
    expect(findDuplicate({ name: "Instagram", username: "lain", email: "" }, existing)).toBeUndefined();
    expect(findDuplicate({ name: "Instagram", username: "", email: "" }, existing)).toBeUndefined();
  });
});
