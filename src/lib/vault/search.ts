import type { Account } from "./types";

export const normalize = (s: string) => s.trim().toLocaleLowerCase();

/** Case-insensitive, partial match across name, username, email, website and category. */
export function matchesQuery(account: Account, query: string): boolean {
  const q = normalize(query);
  if (!q) return true;
  return [account.name, account.username, account.email, account.url, account.category].some((f) =>
    normalize(f ?? "").includes(q),
  );
}

export function searchAccounts(accounts: Account[], query: string, category?: string | null) {
  const cat = category ? normalize(category) : null;
  return accounts
    .filter((a) => (cat ? normalize(a.category) === cat : true))
    .filter((a) => matchesQuery(a, query))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}
