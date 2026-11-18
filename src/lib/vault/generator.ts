export type GeneratorOptions = {
  length: number;
  upper: boolean;
  lower: boolean;
  numbers: boolean;
  symbols: boolean;
  excludeAmbiguous: boolean;
};

export const DEFAULT_GENERATOR: GeneratorOptions = {
  length: 20,
  upper: true,
  lower: true,
  numbers: true,
  symbols: true,
  excludeAmbiguous: false,
};

const SETS = {
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lower: "abcdefghijklmnopqrstuvwxyz",
  numbers: "0123456789",
  symbols: "!@#$%^&*()-_=+[]{};:,.<>?/~",
};
const AMBIGUOUS = new Set("Il1O0o|`'\"");

/** Unbiased random integer in [0, max) using rejection sampling over crypto.getRandomValues. */
export function randomInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0 || max > 2 ** 32) throw new RangeError("invalid max");
  const limit = Math.floor(2 ** 32 / max) * max;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    const v = buf[0] ?? limit;
    if (v < limit) return v % max;
  }
}

export function generatePassword(opts: GeneratorOptions): string {
  const groups = (["upper", "lower", "numbers", "symbols"] as const)
    .filter((k) => opts[k])
    .map((k) => [...SETS[k]].filter((c) => !(opts.excludeAmbiguous && AMBIGUOUS.has(c))));
  if (groups.length === 0) throw new Error("Select at least one character type");
  const length = Math.max(groups.length, Math.min(128, Math.floor(opts.length)));
  const all = groups.flat();
  // Guarantee one character from each selected group, fill the rest from the full pool.
  const chars = groups.map((g) => g[randomInt(g.length)]);
  while (chars.length < length) chars.push(all[randomInt(all.length)]);
  // Fisher–Yates shuffle with the unbiased generator.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export type Strength = { score: 0 | 1 | 2 | 3 | 4; label: string; tips: string[] };

/** Lightweight strength estimate for guidance (not a guarantee). */
export function passwordStrength(pw: string): Strength {
  const tips: string[] = [];
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  else tips.push("Add lowercase letters");
  if (/[A-Z]/.test(pw)) pool += 26;
  else tips.push("Add uppercase letters");
  if (/\d/.test(pw)) pool += 10;
  else tips.push("Add numbers");
  if (/[^A-Za-z0-9]/.test(pw)) pool += 32;
  else tips.push("Add symbols");
  if (pw.length < 12) tips.unshift("Use at least 12 characters");
  const repeats = /(.)\1{2,}/.test(pw);
  if (repeats) tips.push("Avoid repeated characters");
  let bits = pw.length * Math.log2(Math.max(pool, 1));
  if (repeats) bits *= 0.75;
  const score = (bits < 40 ? 0 : bits < 60 ? 1 : bits < 80 ? 2 : bits < 100 ? 3 : 4) as Strength["score"];
  const label = ["Very weak", "Weak", "Fair", "Strong", "Very strong"][score] ?? "Weak";
  return { score: pw.length === 0 ? 0 : score, label: pw.length === 0 ? "Empty" : label, tips };
}
