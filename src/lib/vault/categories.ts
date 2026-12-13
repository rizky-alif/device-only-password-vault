import {
  Briefcase,
  Clapperboard,
  Code2,
  Folder,
  Gamepad2,
  GraduationCap,
  KeyRound,
  Landmark,
  Mail,
  ShoppingBag,
  Tag,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export const DEFAULT_CATEGORIES = [
  "PIN",
  "Banking",
  "E-Wallet",
  "Email",
  "Social Media",
  "Work",
  "Development",
  "Gaming",
  "Shopping",
  "Education",
  "Entertainment",
  "Others",
] as const;

const ICONS: Record<string, LucideIcon> = {
  pin: KeyRound,
  banking: Landmark,
  "e-wallet": Wallet,
  email: Mail,
  "social media": Users,
  work: Briefcase,
  development: Code2,
  gaming: Gamepad2,
  shopping: ShoppingBag,
  education: GraduationCap,
  entertainment: Clapperboard,
  others: Folder,
};

export function categoryIcon(name: string): LucideIcon {
  return ICONS[name.trim().toLocaleLowerCase()] ?? Tag;
}

export function allCategories(custom: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of [...DEFAULT_CATEGORIES, ...custom]) {
    const k = c.trim().toLocaleLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(c.trim());
  }
  return out;
}

// Automatic category suggestion ("kategori otomatis"), purely local and
// rule-based: it only ever looks at the account name and URL the user is
// typing — never the password or notes — and nothing leaves the device.
// Rule order is the priority: an explicit PIN beats the service it belongs
// to ("Pin Bank Jago" and "PIN DANA" are PINs first), e-wallet brands beat
// their shopping parents ("ShopeePay" is not "Shopee"), and bank brands
// come before the generic categories. Every pattern is word-boundary
// anchored so short brands ("bri", "blu", "ovo") cannot match inside
// unrelated words.
const CATEGORY_RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ["PIN", /\bpin\b/],
  [
    "E-Wallet",
    /\b(?:dana|ovo|gopay|go pay|shopeepay|shopee pay|linkaja|link aja|isaku|sakuku|e-?wallet|dompet digital)\b/,
  ],
  [
    "Banking",
    /\b(?:bank|m-?banking|mobile banking|atm|jago|bca|mybca|bri|brimo|mandiri|livin|bni|btn|seabank|blu|jenius|cimb|danamon|permata|bsi|ocbc|panin|muamalat|bukopin|bank mega|mega bank)\b/,
  ],
  ["Email", /\b(?:gmail|outlook|hotmail|proton ?mail|yahoo ?mail|icloud ?mail|e-?mail)\b/],
  [
    "Development",
    /\b(?:github|gitlab|vercel|lovable|supabase|netlify|stackoverflow|stack overflow|npm|docker|cloudflare)\b/,
  ],
  [
    "Education",
    /\b(?:unpam|mentari|kampus|sekolah|kuliah|universitas|mahasiswa|siswa|e-?learning|google classroom|coursera|udemy|perpustakaan)\b/,
  ],
  [
    "Shopping",
    /\b(?:tokopedia|shopee|lazada|blibli|bukalapak|amazon|ebay|tiktok shop|olx|zalora)\b/,
  ],
  [
    "Social Media",
    /\b(?:instagram|tiktok|whatsapp|telegram|facebook|twitter|threads|discord|snapchat|pinterest|reddit)\b|\bx\.com\b/,
  ],
  [
    "Gaming",
    /\b(?:steam|mobile legends|roblox|valorant|genshin|free fire|pubg|epic games|playstation|xbox|nintendo|game|gaming)\b/,
  ],
  [
    "Entertainment",
    /\b(?:netflix|spotify|youtube|disney|hbo|vidio|viu|apple music|prime video)\b/,
  ],
  ["Work", /\b(?:kerja|kantor|linkedin|slack|microsoft teams|google workspace)\b/],
];

/**
 * Suggest a default category from an account name and/or URL.
 * Returns "Others" when nothing is recognised.
 */
export function suggestCategory(name: string, url = ""): string {
  const haystack = `${name} ${url}`.toLocaleLowerCase();
  for (const [category, pattern] of CATEGORY_RULES) {
    if (pattern.test(haystack)) return category;
  }
  return "Others";
}

/** One proposed move in a "Rapikan kategori" (tidy categories) preview. */
export type CategoryTidySuggestion = {
  accountId: string;
  name: string;
  from: string;
  to: string;
};

/**
 * Plan a tidy-up of existing entries' categories using the same local
 * suggestion rules as new entries. Only clear improvements are proposed:
 * the suggestion must differ from the current category and must not be
 * "Others" — an unrecognised account is never moved into Others, and an
 * entry that is already in its suggested category is left alone. This
 * only computes the preview; nothing changes until the user confirms.
 */
export function planCategoryTidy(
  accounts: ReadonlyArray<{ id: string; name: string; url: string; category: string }>,
): CategoryTidySuggestion[] {
  const plan: CategoryTidySuggestion[] = [];
  for (const account of accounts) {
    const to = suggestCategory(account.name, account.url);
    if (to === "Others") continue;
    if (to.toLocaleLowerCase() === account.category.trim().toLocaleLowerCase()) continue;
    plan.push({ accountId: account.id, name: account.name, from: account.category, to });
  }
  return plan;
}
