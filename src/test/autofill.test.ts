import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildAutofillIndex,
  cancelAutofill,
  clearAutofillIndex,
  isAutofillServiceEnabled,
  matchAccounts,
  normalizeDomain,
  parseAutofillParams,
  requestAutofillFill,
  syncAutofillIndex,
  type AndroidBridge,
} from "@/lib/vault/autofill";
import type { Account } from "@/lib/vault/types";

// Android autofill stage 2 ("isi otomatis"), web side: conservative
// matching, a metadata-only index for native, and a bridge that is a safe
// no-op in the PWA/browser. Wrong-account offers are the failure mode
// being guarded against, so look-alike domains and unknown packages must
// match nothing.

const account = (o: Partial<Account>): Account => ({
  id: o.id ?? "id-1",
  name: o.name ?? "Akun",
  username: o.username ?? "",
  email: o.email ?? "",
  password: o.password ?? "rahasia-kuat-123",
  url: o.url ?? "",
  category: o.category ?? "Others",
  notes: o.notes ?? "",
  favorite: false,
  createdAt: 1,
  updatedAt: 1,
});

const ids = (list: Account[]) => list.map((a) => a.id);

afterEach(() => {
  delete window.AndroidBridge;
  vi.restoreAllMocks();
});

describe("normalizeDomain", () => {
  it("lowercases and strips scheme, www, port, path and trailing dot", () => {
    expect(normalizeDomain("HTTPS://WWW.Instagram.com:443/accounts/login?x=1")).toBe(
      "instagram.com",
    );
    expect(normalizeDomain("login.instagram.com.")).toBe("login.instagram.com");
    expect(normalizeDomain("www.shopee.co.id")).toBe("shopee.co.id");
  });

  it("rejects things that are not host names", () => {
    expect(normalizeDomain("")).toBeNull();
    expect(normalizeDomain("bukan domain!")).toBeNull();
    expect(normalizeDomain("-salah-.com")).toBeNull();
  });
});

describe("matchAccounts by web domain", () => {
  const ig = account({ id: "ig", name: "Instagram", url: "https://www.instagram.com" });
  const igLogin = account({ id: "ig-login", name: "IG kedua", url: "login.instagram.com" });
  const evil = account({
    id: "evil",
    name: "Instagram palsu",
    url: "https://instagram.com.evil.com",
  });
  const lookalike = account({ id: "look", name: "Evil IG", url: "https://evilinstagram.com" });

  it("matches the exact host and subdomains in both directions", () => {
    expect(ids(matchAccounts([ig], { webDomain: "instagram.com" }))).toEqual(["ig"]);
    expect(ids(matchAccounts([ig], { webDomain: "www.instagram.com" }))).toEqual(["ig"]);
    expect(ids(matchAccounts([ig], { webDomain: "login.instagram.com" }))).toEqual(["ig"]);
    expect(ids(matchAccounts([igLogin], { webDomain: "instagram.com" }))).toEqual(["ig-login"]);
    expect(ids(matchAccounts([ig], { webDomain: "https://instagram.com:443/login" }))).toEqual([
      "ig",
    ]);
  });

  it("never matches look-alike domains", () => {
    expect(matchAccounts([evil], { webDomain: "instagram.com" })).toEqual([]);
    expect(matchAccounts([lookalike], { webDomain: "instagram.com" })).toEqual([]);
    expect(matchAccounts([ig], { webDomain: "instagram.com.evil.com" })).toEqual([]);
    expect(matchAccounts([ig], { webDomain: "evilinstagram.com" })).toEqual([]);
    // A bare public suffix is not a site.
    expect(
      matchAccounts([account({ url: "https://shopee.co.id" })], { webDomain: "co.id" }),
    ).toEqual([]);
  });

  it("matches URL-less accounts by known service name, whole word only", () => {
    const noUrl = account({ id: "nourl", name: "Instagram pribadi" });
    const gmail = account({ id: "gmail", name: "Gmail utama", category: "Email" });
    const generic = account({ id: "generic", name: "Akun belanja" });
    const substring = account({ id: "sub", name: "Instagramable" });
    expect(ids(matchAccounts([noUrl], { webDomain: "instagram.com" }))).toEqual(["nourl"]);
    expect(ids(matchAccounts([noUrl], { webDomain: "www.instagram.com" }))).toEqual(["nourl"]);
    expect(ids(matchAccounts([gmail], { webDomain: "accounts.google.com" }))).toEqual(["gmail"]);
    expect(matchAccounts([generic], { webDomain: "tokopedia.com" })).toEqual([]);
    expect(matchAccounts([substring], { webDomain: "instagram.com" })).toEqual([]);
    // Unknown domain + URL-less account: no guessing from the domain text.
    expect(
      matchAccounts([account({ name: "Contoh" })], { webDomain: "contoh.example.com" }),
    ).toEqual([]);
  });

  it("a mismatched account URL never falls back to name matching", () => {
    const wrongSite = account({ id: "wrong", name: "Instagram", url: "https://situs-lain.com" });
    expect(matchAccounts([wrongSite], { webDomain: "instagram.com" })).toEqual([]);
  });

  it("web domain decides when a package is also present (browser)", () => {
    expect(
      ids(matchAccounts([ig], { packageName: "com.android.chrome", webDomain: "instagram.com" })),
    ).toEqual(["ig"]);
    expect(
      matchAccounts([ig], { packageName: "com.instagram.android", webDomain: "tokopedia.com" }),
    ).toEqual([]);
  });

  it("invalid or empty target matches nothing", () => {
    expect(matchAccounts([ig], {})).toEqual([]);
    expect(matchAccounts([ig], { webDomain: "bukan domain" })).toEqual([]);
    expect(matchAccounts([ig], { webDomain: "localhost" })).toEqual([]);
  });
});

describe("matchAccounts by package", () => {
  it("matches known packages by service name or account URL host", () => {
    const byName = account({ id: "name", name: "Instagram" });
    const byUrl = account({ id: "url", name: "Akun foto", url: "https://instagram.com" });
    const other = account({ id: "other", name: "Tokopedia" });
    expect(
      ids(matchAccounts([byName, byUrl, other], { packageName: "com.instagram.android" })),
    ).toEqual(["name", "url"]);
    expect(
      ids(
        matchAccounts([account({ id: "jago", name: "Bank Jago", category: "Banking" })], {
          packageName: "com.jago.digitalBanking",
        }),
      ),
    ).toEqual(["jago"]);
    expect(
      ids(
        matchAccounts([account({ id: "tt", name: "TikTok" })], {
          packageName: "com.ss.android.ugc.trill",
        }),
      ),
    ).toEqual(["tt"]);
    expect(
      ids(
        matchAccounts([account({ id: "gm", name: "Gmail" })], {
          packageName: "com.google.android.gm",
        }),
      ),
    ).toEqual(["gm"]);
  });

  it("matches Indonesian public services (Mobile JKN regression, 2026-12-16)", () => {
    const jkn = account({ id: "jkn", name: "Akun JKN BPJS" });
    const gmail = account({ id: "gmail", name: "Gmail utama", category: "Email" });
    expect(ids(matchAccounts([jkn, gmail], { packageName: "app.bpjs.mobile" }))).toEqual(["jkn"]);
    expect(
      ids(matchAccounts([jkn], { packageName: "com.android.chrome", webDomain: "bpjs-kesehatan.go.id" })),
    ).toEqual(["jkn"]);
    expect(
      matchAccounts([jkn], { packageName: "com.android.chrome", webDomain: "bpjs-kesehatan.go.id.evil.com" }),
    ).toEqual([]);
    const pin = account({ id: "pinjkn", name: "PIN JKN", category: "PIN", password: "483920" });
    expect(matchAccounts([pin], { packageName: "app.bpjs.mobile" })).toEqual([]);
    expect(
      ids(matchAccounts([account({ id: "pln", name: "PLN Mobile" })], { packageName: "com.icon.pln123" })),
    ).toEqual(["pln"]);
    expect(
      ids(
        matchAccounts([account({ id: "mp", name: "MyPertamina" })], {
          packageName: "com.dafturn.mypertamina",
        }),
      ),
    ).toEqual(["mp"]);
    expect(
      ids(
        matchAccounts([account({ id: "ts", name: "MyTelkomsel" })], {
          packageName: "com.telkomsel.telkomselcm",
        }),
      ),
    ).toEqual(["ts"]);
    expect(
      ids(
        matchAccounts([account({ id: "paspor", name: "M-Paspor" })], {
          packageName: "id.go.imigrasi.paspor_online",
        }),
      ),
    ).toEqual(["paspor"]);
    expect(
      ids(
        matchAccounts([account({ id: "ikd", name: "IKD Dukcapil" })], {
          packageName: "gov.dukcapil.mobile_id",
        }),
      ),
    ).toEqual(["ikd"]);
  });

  it("unknown packages and browsers without a domain match nothing", () => {
    const ig = account({ name: "Instagram", url: "https://instagram.com" });
    expect(matchAccounts([ig], { packageName: "com.contoh.instagram.palsu" })).toEqual([]);
    expect(matchAccounts([ig], { packageName: "com.android.chrome" })).toEqual([]);
    expect(matchAccounts([ig], { packageName: "com.sec.android.app.sbrowser" })).toEqual([]);
  });
});

describe("PIN entries are never offered", () => {
  it("excluded from matching and from the index, whatever the target", () => {
    const pin = account({
      id: "pin",
      name: "Pin Instagram",
      category: "PIN",
      password: "483920",
      url: "https://instagram.com",
    });
    const normal = account({ id: "normal", name: "Instagram", url: "https://instagram.com" });
    expect(ids(matchAccounts([pin, normal], { webDomain: "instagram.com" }))).toEqual(["normal"]);
    expect(ids(matchAccounts([pin], { packageName: "com.instagram.android" }))).toEqual([]);
    expect(ids(buildAutofillIndex([pin, normal]) as Account[])).toEqual(["normal"]);
  });

  it("password-less entries are not offered either", () => {
    const empty = account({ id: "empty", name: "Instagram", password: "" });
    expect(matchAccounts([empty], { webDomain: "instagram.com" })).toEqual([]);
    expect(buildAutofillIndex([empty])).toEqual([]);
  });
});

describe("autofill index + bridge", () => {
  const accounts = [
    account({
      id: "a1",
      name: "Instagram",
      username: "alif",
      email: "alif@contoh.id",
      password: "sandi-sangat-rahasia",
      url: "https://instagram.com",
      category: "Social Media",
      notes: "catatan rahasia",
    }),
  ];

  it("index carries metadata only — no password, no notes", () => {
    const index = buildAutofillIndex(accounts);
    expect(index).toEqual([
      {
        id: "a1",
        name: "Instagram",
        username: "alif",
        email: "alif@contoh.id",
        url: "https://instagram.com",
        category: "Social Media",
      },
    ]);
    const json = JSON.stringify(index);
    expect(json).not.toContain("sandi-sangat-rahasia");
    expect(json).not.toContain("catatan rahasia");
    expect(json).not.toContain("password");
    expect(json).not.toContain("notes");
  });

  it("sync sends metadata JSON to the bridge; clear/fill/cancel pass through", () => {
    const bridge: AndroidBridge = {
      syncAutofillIndex: vi.fn(),
      clearAutofillIndex: vi.fn(),
      autofillFill: vi.fn(),
      autofillCancel: vi.fn(),
      isAutofillServiceEnabled: vi.fn(() => true),
      openAutofillSettings: vi.fn(),
    };
    window.AndroidBridge = bridge;

    syncAutofillIndex(accounts);
    expect(bridge.syncAutofillIndex).toHaveBeenCalledTimes(1);
    const sent = (bridge.syncAutofillIndex as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[0] as string;
    expect(JSON.parse(sent)).toEqual(buildAutofillIndex(accounts));
    expect(sent).not.toContain("sandi-sangat-rahasia");

    clearAutofillIndex();
    expect(bridge.clearAutofillIndex).toHaveBeenCalledTimes(1);

    expect(requestAutofillFill(accounts[0]!)).toBe(true);
    expect(bridge.autofillFill).toHaveBeenCalledWith("a1", "alif", "sandi-sangat-rahasia");
    // Username falls back to email.
    requestAutofillFill(account({ id: "a2", username: "", email: "e@contoh.id", password: "x" }));
    expect(bridge.autofillFill).toHaveBeenLastCalledWith("a2", "e@contoh.id", "x");

    expect(cancelAutofill()).toBe(true);
    expect(bridge.autofillCancel).toHaveBeenCalledTimes(1);
    expect(isAutofillServiceEnabled()).toBe(true);
  });

  it("every bridge call is a safe no-op without the Android bridge (PWA)", () => {
    expect(() => syncAutofillIndex(accounts)).not.toThrow();
    expect(() => clearAutofillIndex()).not.toThrow();
    expect(requestAutofillFill(accounts[0]!)).toBe(false);
    expect(cancelAutofill()).toBe(false);
    expect(isAutofillServiceEnabled()).toBe(false);
  });

  it("a throwing bridge never breaks the vault", () => {
    window.AndroidBridge = {
      syncAutofillIndex: () => {
        throw new Error("native mati");
      },
      clearAutofillIndex: () => {
        throw new Error("native mati");
      },
      autofillFill: () => {
        throw new Error("native mati");
      },
      autofillCancel: () => {
        throw new Error("native mati");
      },
      isAutofillServiceEnabled: () => {
        throw new Error("native mati");
      },
      openAutofillSettings: () => {
        throw new Error("native mati");
      },
    };
    expect(() => syncAutofillIndex(accounts)).not.toThrow();
    expect(requestAutofillFill(accounts[0]!)).toBe(false);
    expect(isAutofillServiceEnabled()).toBe(false);
  });
});

describe("parseAutofillParams", () => {
  it("parses the native launch URL parameters", () => {
    expect(
      parseAutofillParams("?sw=off&autofill=1&accountId=abc&package=com.instagram.android&domain="),
    ).toEqual({ accountId: "abc", packageName: "com.instagram.android" });
    expect(parseAutofillParams("autofill=1&domain=instagram.com")).toEqual({
      webDomain: "instagram.com",
    });
    expect(parseAutofillParams("?autofill=1")).toEqual({});
  });

  it("returns null for normal launches", () => {
    expect(parseAutofillParams("")).toBeNull();
    expect(parseAutofillParams("?sw=off")).toBeNull();
    expect(parseAutofillParams("?autofill=0&domain=instagram.com")).toBeNull();
    expect(parseAutofillParams("?autofill=true")).toBeNull();
  });
});
