import type { Account } from "./types";

// Android autofill, stage 2 ("isi otomatis") — web side.
//
// The Android app (WebView, same local origin/IndexedDB) registers a native
// AutofillService. Native only ever sees a metadata index (id, name,
// username, email, url, category — never passwords or notes), which it
// stores encrypted with the Android Keystore, and offers LOCKED datasets
// for accounts that match the app/site asking for credentials. Tapping a
// dataset opens the vault in autofill mode
// (?sw=off&autofill=1&accountId=…&package=…&domain=…), the user unlocks
// with the PIN / Master Password as usual, confirms the account here, and
// only then does the password cross the bridge for that single fill.
//
// Matching is deliberately conservative: offering the wrong account is far
// worse than offering none. Unknown packages match nothing, look-alike
// domains (instagram.com.evil.com, evilinstagram.com) never match, and
// PIN-category entries are never offered. Save-autofill (offering to store
// new credentials) is NOT implemented.

/** What is asking for credentials: a native app and/or a website. */
export type AutofillTarget = {
  packageName?: string;
  webDomain?: string;
};

/** Parsed `?autofill=1&accountId=…&package=…&domain=…` parameters. */
export type AutofillParams = AutofillTarget & {
  accountId?: string;
};

/** Metadata for one account, as synced to native. No password, no notes. */
export type AutofillIndexEntry = {
  id: string;
  name: string;
  username: string;
  email: string;
  url: string;
  category: string;
};

/**
 * Bridge injected by the Android app as `window.AndroidBridge`. It is
 * undefined in the PWA / a normal browser, so every call goes through the
 * helpers below and is a safe no-op there.
 */
export type AndroidBridge = {
  syncAutofillIndex(json: string): void;
  clearAutofillIndex(): void;
  autofillFill(accountId: string, username: string, password: string): void;
  autofillCancel(): void;
  isAutofillServiceEnabled(): boolean;
  openAutofillSettings(): void;
};

declare global {
  interface Window {
    AndroidBridge?: AndroidBridge;
  }
}

export function getAndroidBridge(): AndroidBridge | null {
  if (typeof window === "undefined") return null;
  try {
    return window.AndroidBridge ?? null;
  } catch {
    return null;
  }
}

/** Run a bridge call, swallowing native errors. Returns whether it ran. */
function callBridge(fn: (bridge: AndroidBridge) => void): boolean {
  const bridge = getAndroidBridge();
  if (!bridge) return false;
  try {
    fn(bridge);
    return true;
  } catch {
    return false;
  }
}

/**
 * Metadata index for native: every fillable account's id/name/username/
 * email/url/category. Passwords and notes are never included, and
 * PIN-category entries are left out entirely so native can never offer
 * them as a dataset.
 */
export function buildAutofillIndex(accounts: readonly Account[]): AutofillIndexEntry[] {
  return accounts.filter(isOfferable).map((a) => ({
    id: a.id,
    name: a.name,
    username: a.username,
    email: a.email,
    url: a.url,
    category: a.category,
  }));
}

/** Push the metadata index to native (no-op outside the Android app). */
export function syncAutofillIndex(accounts: readonly Account[]): void {
  callBridge((bridge) => bridge.syncAutofillIndex(JSON.stringify(buildAutofillIndex(accounts))));
}

/** Drop the native metadata index (vault wiped). No-op without the bridge. */
export function clearAutofillIndex(): void {
  callBridge((bridge) => bridge.clearAutofillIndex());
}

/**
 * Hand the confirmed account's credentials to native for this one fill.
 * Username falls back to email. Returns false when there is no bridge
 * (PWA/browser), so the UI can say autofill is unavailable here.
 */
export function requestAutofillFill(account: Account): boolean {
  return callBridge((bridge) =>
    bridge.autofillFill(account.id, account.username || account.email, account.password),
  );
}

/** Tell native the user cancelled; native closes the autofill activity. */
export function cancelAutofill(): boolean {
  return callBridge((bridge) => bridge.autofillCancel());
}

export function isAutofillServiceEnabled(): boolean {
  const bridge = getAndroidBridge();
  if (!bridge) return false;
  try {
    return bridge.isAutofillServiceEnabled() === true;
  } catch {
    return false;
  }
}

export function openAutofillSettings(): boolean {
  return callBridge((bridge) => bridge.openAutofillSettings());
}

/**
 * Parse the autofill launch parameters. Returns null unless `autofill=1`,
 * so normal app launches are unaffected. Empty accountId/package/domain
 * values count as absent.
 */
export function parseAutofillParams(search: string): AutofillParams | null {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (params.get("autofill") !== "1") return null;
  const clean = (v: string | null) => {
    const t = v?.trim();
    return t ? t : undefined;
  };
  const out: AutofillParams = {};
  const accountId = clean(params.get("accountId"));
  const packageName = clean(params.get("package"));
  const webDomain = clean(params.get("domain"));
  if (accountId) out.accountId = accountId;
  if (packageName) out.packageName = packageName;
  if (webDomain) out.webDomain = webDomain;
  return out;
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

/**
 * An account can be offered for autofill only if it is not a PIN entry and
 * actually has a password to fill.
 */
function isOfferable(account: Account): boolean {
  if (account.category.trim().toLocaleLowerCase() === "pin") return false;
  return account.password.length > 0;
}

/**
 * Normalise a host/domain: lowercase, drop scheme, path, port, userinfo,
 * trailing dot and leading "www.". Returns null for anything that is not a
 * plausible host name.
 */
export function normalizeDomain(input: string): string | null {
  let host = input.trim().toLocaleLowerCase();
  if (!host) return null;
  const scheme = host.indexOf("://");
  if (scheme !== -1) host = host.slice(scheme + 3);
  host = host.split(/[/?#]/, 1)[0] ?? "";
  const at = host.lastIndexOf("@");
  if (at !== -1) host = host.slice(at + 1);
  host = host.split(":", 1)[0] ?? "";
  while (host.endsWith(".")) host = host.slice(0, -1);
  while (host.startsWith("www.")) host = host.slice(4);
  if (!host || host.length > 253) return null;
  const labels = host.split(".");
  for (const label of labels) {
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) return null;
  }
  return host;
}

/** Host of a user-entered account URL, or null when there is no usable one. */
function hostFromUrl(url: string): string | null {
  const raw = url.trim();
  if (!raw || /\s/.test(raw)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return normalizeDomain(parsed.hostname);
  } catch {
    return null;
  }
}

// Bare public suffixes: "co.id" alone is not a site, so it must never act
// as the shared part that makes two hosts "the same site".
const PUBLIC_SUFFIXES = new Set([
  "co.id",
  "or.id",
  "ac.id",
  "sch.id",
  "go.id",
  "web.id",
  "my.id",
  "biz.id",
  "net.id",
  "desa.id",
  "mil.id",
  "co.uk",
  "com.au",
  "com.br",
  "com.sg",
  "com.my",
]);

/**
 * Do two hosts belong to the same site? True when they are equal, or one
 * is a subdomain of the other and the shared (shorter) host is a real
 * registrable-looking domain (at least two labels, not a bare public
 * suffix). This rejects instagram.com.evil.com and evilinstagram.com for
 * instagram.com, while login.instagram.com matches instagram.com.
 */
function hostsMatch(a: string, b: string): boolean {
  if (a === b) return a.includes(".") && !PUBLIC_SUFFIXES.has(a);
  const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];
  if (!longer.endsWith(`.${shorter}`)) return false;
  return shorter.includes(".") && !PUBLIC_SUFFIXES.has(shorter);
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole-word, case-insensitive name match ("bri" must not hit "brilian"). */
function nameMatchesService(accountName: string, serviceNames: readonly string[]): boolean {
  const name = accountName.toLocaleLowerCase();
  return serviceNames.some((service) =>
    new RegExp(`\\b${escapeRegExp(service.toLocaleLowerCase())}\\b`).test(name),
  );
}

type Service = {
  /** Words that identify the service in an account name. */
  names: readonly string[];
  /** Domains that identify the service in an account URL / web domain. */
  domains: readonly string[];
};

// Known services, keyed by a stable id. Domain lookup picks the longest
// matching domain, so accounts.google.com resolves to Google and
// shopee.co.id to Shopee. Generic words ("live", "wa", "ig", "fb") are
// deliberately not service names.
const SERVICES: Record<string, Service> = {
  instagram: { names: ["instagram"], domains: ["instagram.com"] },
  facebook: { names: ["facebook"], domains: ["facebook.com", "fb.com"] },
  tiktok: { names: ["tiktok"], domains: ["tiktok.com"] },
  twitter: { names: ["twitter", "x"], domains: ["twitter.com", "x.com"] },
  whatsapp: { names: ["whatsapp"], domains: ["whatsapp.com"] },
  telegram: { names: ["telegram"], domains: ["telegram.org"] },
  google: {
    names: ["google", "gmail"],
    domains: ["google.com", "accounts.google.com", "gmail.com"],
  },
  youtube: { names: ["youtube", "google", "gmail"], domains: ["youtube.com"] },
  microsoft: {
    names: ["microsoft", "outlook", "hotmail"],
    domains: ["microsoft.com", "microsoftonline.com", "live.com", "outlook.com", "hotmail.com"],
  },
  apple: { names: ["apple", "icloud"], domains: ["apple.com", "icloud.com"] },
  amazon: { names: ["amazon"], domains: ["amazon.com", "amazon.co.id"] },
  netflix: { names: ["netflix"], domains: ["netflix.com"] },
  spotify: { names: ["spotify"], domains: ["spotify.com"] },
  github: { names: ["github"], domains: ["github.com"] },
  gitlab: { names: ["gitlab"], domains: ["gitlab.com"] },
  discord: { names: ["discord"], domains: ["discord.com"] },
  linkedin: { names: ["linkedin"], domains: ["linkedin.com"] },
  yahoo: { names: ["yahoo"], domains: ["yahoo.com"] },
  proton: {
    names: ["proton", "protonmail", "proton mail"],
    domains: ["proton.me", "protonmail.com"],
  },
  roblox: { names: ["roblox"], domains: ["roblox.com"] },
  steam: { names: ["steam"], domains: ["steampowered.com", "steamcommunity.com"] },
  tokopedia: { names: ["tokopedia"], domains: ["tokopedia.com"] },
  shopee: { names: ["shopee"], domains: ["shopee.co.id", "shopee.com"] },
  lazada: { names: ["lazada"], domains: ["lazada.co.id", "lazada.com"] },
  blibli: { names: ["blibli"], domains: ["blibli.com"] },
  bukalapak: { names: ["bukalapak"], domains: ["bukalapak.com"] },
  zalora: { names: ["zalora"], domains: ["zalora.co.id"] },
  olx: { names: ["olx"], domains: ["olx.co.id"] },
  dana: { names: ["dana"], domains: ["dana.id"] },
  ovo: { names: ["ovo"], domains: ["ovo.id"] },
  gopay: { names: ["gopay", "go pay"], domains: ["gopay.co.id"] },
  gojek: { names: ["gojek", "gopay", "go pay"], domains: ["gojek.com", "gopay.co.id"] },
  linkaja: { names: ["linkaja", "link aja"], domains: ["linkaja.id"] },
  bca: { names: ["bca", "mybca"], domains: ["bca.co.id"] },
  bri: { names: ["bri", "brimo"], domains: ["bri.co.id"] },
  mandiri: { names: ["mandiri", "livin"], domains: ["bankmandiri.co.id"] },
  bni: { names: ["bni"], domains: ["bni.co.id"] },
  jago: { names: ["jago", "bank jago"], domains: ["jago.com"] },
  seabank: { names: ["seabank"], domains: ["seabank.co.id"] },
  btn: { names: ["btn"], domains: ["btn.co.id"] },
  // Indonesian public services (package names verified on Google Play
  // listings, 2026-12-16, after the user's Mobile JKN test offered
  // nothing because the package was unknown here).
  bpjs: { names: ["bpjs", "jkn"], domains: ["bpjs-kesehatan.go.id"] },
  pln: { names: ["pln"], domains: ["pln.co.id"] },
  pertamina: { names: ["pertamina", "mypertamina"], domains: ["pertamina.com", "mypertamina.id"] },
  telkomsel: { names: ["telkomsel", "mytelkomsel"], domains: ["telkomsel.com"] },
  mpaspor: { names: ["paspor", "m-paspor", "mpaspor", "imigrasi"], domains: ["imigrasi.go.id"] },
  ikd: { names: ["ikd", "dukcapil", "ktp digital"], domains: ["dukcapil.kemendagri.go.id"] },
};

/** Service for a web domain, by longest known-domain suffix match. */
function serviceForDomain(domain: string): Service | null {
  let best: Service | null = null;
  let bestLength = 0;
  for (const service of Object.values(SERVICES)) {
    for (const known of service.domains) {
      if ((domain === known || domain.endsWith(`.${known}`)) && known.length > bestLength) {
        best = service;
        bestLength = known.length;
      }
    }
  }
  return best;
}

// Known Android packages -> service. Unknown packages match NOTHING: the
// package name is never guessed from its parts, so a random app cannot
// fish for credentials by naming itself like a bank.
const PACKAGE_SERVICES: Record<string, string> = {
  "com.instagram.android": "instagram",
  "com.facebook.katana": "facebook",
  "com.facebook.lite": "facebook",
  "com.zhiliaoapp.musically": "tiktok",
  "com.ss.android.ugc.trill": "tiktok",
  "com.twitter.android": "twitter",
  "com.whatsapp": "whatsapp",
  "com.whatsapp.w4b": "whatsapp",
  "org.telegram.messenger": "telegram",
  "org.telegram.messenger.web": "telegram",
  "com.google.android.gm": "google",
  "com.google.android.youtube": "youtube",
  "com.microsoft.office.outlook": "microsoft",
  "com.tokopedia.tkpd": "tokopedia",
  "com.shopee.id": "shopee",
  "com.lazada.android": "lazada",
  "com.netflix.mediaclient": "netflix",
  "com.spotify.music": "spotify",
  "id.dana": "dana",
  "ovo.id": "ovo",
  "com.gojek.app": "gojek",
  "com.bca": "bca",
  "id.co.bri.brimo": "bri",
  "id.bmri.livin": "mandiri",
  "id.co.bni.mbanking": "bni",
  "com.jago.digitalbanking": "jago",
  "com.github.android": "github",
  "com.discord": "discord",
  "com.linkedin.android": "linkedin",
  "com.amazon.mshop.android.shopping": "amazon",
  "com.roblox.client": "roblox",
  "com.valvesoftware.android.steam.community": "steam",
  "app.bpjs.mobile": "bpjs",
  "com.icon.pln123": "pln",
  "com.dafturn.mypertamina": "pertamina",
  "com.telkomsel.telkomselcm": "telkomsel",
  "id.go.imigrasi.paspor_online": "mpaspor",
  "gov.dukcapil.mobile_id": "ikd",
};

// Browsers ask on behalf of websites: without a web domain they match
// nothing (they are also simply absent from PACKAGE_SERVICES; this set
// documents the intent and guards against future additions).
const BROWSER_PACKAGES = new Set([
  "com.android.chrome",
  "com.chrome.beta",
  "com.chrome.dev",
  "org.mozilla.firefox",
  "org.mozilla.fenix",
  "com.microsoft.emmx",
  "com.opera.browser",
  "com.opera.mini.native",
  "com.brave.browser",
  "com.sec.android.app.sbrowser",
  "com.ucmobile.intl",
  "com.kiwibrowser.browser",
  "com.vivaldi.browser",
  "org.torproject.torbrowser",
]);

function matchesWebDomain(account: Account, domain: string): boolean {
  const host = hostFromUrl(account.url);
  if (host && host.includes(".")) {
    // The account names a site: only that site (or its subdomains) counts.
    // A mismatched URL never falls back to name matching.
    return hostsMatch(host, domain);
  }
  // No usable URL: match by known service name only.
  const service = serviceForDomain(domain);
  return service !== null && nameMatchesService(account.name, service.names);
}

function matchesPackage(account: Account, packageName: string): boolean {
  const pkg = packageName.trim().toLocaleLowerCase();
  if (BROWSER_PACKAGES.has(pkg)) return false;
  const serviceId = PACKAGE_SERVICES[pkg];
  if (!serviceId) return false;
  const service = SERVICES[serviceId];
  if (!service) return false;
  if (nameMatchesService(account.name, service.names)) return true;
  const host = hostFromUrl(account.url);
  return host !== null && service.domains.some((domain) => hostsMatch(host, domain));
}

/**
 * Accounts that may be offered for this target, in vault order. When a web
 * domain is present it decides (browser case), even if a package is also
 * given. PIN entries and password-less entries are never offered.
 */
export function matchAccounts(accounts: readonly Account[], target: AutofillTarget): Account[] {
  const offerable = accounts.filter(isOfferable);
  const rawDomain = target.webDomain?.trim();
  if (rawDomain) {
    const domain = normalizeDomain(rawDomain);
    if (!domain || !domain.includes(".")) return [];
    return offerable.filter((account) => matchesWebDomain(account, domain));
  }
  const packageName = target.packageName?.trim();
  if (packageName) {
    return offerable.filter((account) => matchesPackage(account, packageName));
  }
  return [];
}
