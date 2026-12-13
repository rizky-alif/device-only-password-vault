import { suggestCategory } from "./categories";
import type { Account, AccountInput } from "./types";

// "Tambah dari teks": turn text pasted from the user's notepad into
// account drafts. Everything here is local and rule-based — the pasted
// text contains real passwords, so it is never sent anywhere, logged, or
// stored raw; the caller clears the textarea after save/cancel and only
// the confirmed drafts reach the encrypted store (never silently: the
// preview is mandatory). Photo/OCR import was explicitly deferred by
// the user in favour of paste-text first.

export type PastedAccountDraft = AccountInput & {
  /** Human-readable problems the user should check in the preview. */
  warnings: string[];
  /** Password came from a labelled PIN line, so category PIN wins. */
  pinLabel: boolean;
};

const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const URL_RE = /^(?:https?:\/\/|www\.)[^\s]+$/i;
const DOMAIN_RE = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s]*)?$/i;
const SEPARATOR_RE = /^\s*[-=*_]{3,}\s*$/;

type Field = "name" | "email" | "username" | "password" | "pin" | "url" | "notes";

const LABELS: Record<string, Field> = {
  nama: "name",
  akun: "name",
  judul: "name",
  app: "name",
  aplikasi: "name",
  email: "email",
  username: "username",
  user: "username",
  "no hp": "username",
  "no. hp": "username",
  nomor: "username",
  password: "password",
  pass: "password",
  sandi: "password",
  "kata sandi": "password",
  pin: "pin",
  url: "url",
  website: "url",
  link: "url",
  catatan: "notes",
  note: "notes",
  notes: "notes",
};

const LABEL_RE =
  /^\s*(nama|akun|judul|app|aplikasi|email|username|user|no\.?\s*hp|nomor|password|pass|sandi|kata sandi|pin|url|website|link|catatan|notes?)\s*[:=]\s*(.*)$/i;

function emptyDraft(): PastedAccountDraft & { pinLabel: boolean } {
  return {
    name: "",
    username: "",
    email: "",
    password: "",
    url: "",
    category: "Others",
    notes: "",
    favorite: false,
    warnings: [],
    pinLabel: false,
  };
}

function appendNote(d: PastedAccountDraft, text: string) {
  d.notes = d.notes ? `${d.notes}\n${text}` : text;
}

function setIdentity(d: PastedAccountDraft, field: Field, value: string) {
  // Email-shaped values go to the email field wherever they were labelled;
  // anything else (username, phone number) goes to username.
  if (field === "email" && EMAIL_RE.test(value)) {
    if (!d.email) d.email = value;
    else appendNote(d, value);
  } else if (!d.username) {
    d.username = value;
  } else if (EMAIL_RE.test(value) && !d.email) {
    d.email = value;
  } else {
    appendNote(d, value);
  }
}

function applyLabel(d: PastedAccountDraft & { pinLabel: boolean }, field: Field, value: string) {
  if (!value) return;
  switch (field) {
    case "name":
      if (!d.name) d.name = value;
      else appendNote(d, value);
      break;
    case "email":
    case "username":
      setIdentity(d, field, value);
      break;
    case "password":
      if (!d.password) d.password = value;
      else appendNote(d, value);
      break;
    case "pin":
      // A labelled PIN is the password of a PIN entry; category PIN wins
      // over the service it belongs to (e.g. "Akun DANA" + "PIN: 123456").
      d.pinLabel = true;
      if (!d.password) d.password = value;
      else appendNote(d, value);
      break;
    case "url":
      if (!d.url) d.url = value;
      else appendNote(d, value);
      break;
    case "notes":
      appendNote(d, value);
      break;
  }
}

function finish(d: PastedAccountDraft & { pinLabel: boolean }): PastedAccountDraft {
  d.name = d.name.trim();
  d.username = d.username.trim();
  d.email = d.email.trim();
  d.url = d.url.trim();
  if (!d.name && d.url) {
    const host = d.url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split("/")[0] ?? "";
    d.name = host.split(".")[0] ?? "";
    if (d.name) d.name = d.name.charAt(0).toUpperCase() + d.name.slice(1);
  }
  d.category = d.pinLabel ? "PIN" : suggestCategory(d.name, d.url);
  if (!d.name) d.warnings.push("Nama akun kosong — isi dulu sebelum disimpan.");
  if (!d.password) d.warnings.push("Password/PIN kosong — isi dulu sebelum disimpan.");
  return d;
}

/** Split pasted text into blocks on blank lines or ---/===/*** lines. */
function splitBlocks(text: string): string[][] {
  const blocks: string[][] = [];
  let current: string[] = [];
  const flush = () => {
    if (current.length) blocks.push(current);
    current = [];
  };
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line || SEPARATOR_RE.test(line)) {
      flush();
      continue;
    }
    // A repeated name label starts a new account even without a blank line.
    const label = LABEL_RE.exec(line);
    if (
      label &&
      LABELS[label[1]!.toLocaleLowerCase().replace(/\s+/g, " ")] === "name" &&
      current.some((l) => LABEL_RE.test(l))
    ) {
      flush();
    }
    current.push(line);
  }
  flush();
  return blocks;
}

function isCompactLine(line: string): boolean {
  if (LABEL_RE.test(line)) return false;
  if (/[|;\t]/.test(line)) return line.split(/[|;\t]/).filter((p) => p.trim()).length >= 3;
  if (line.includes(",")) return line.split(",").filter((p) => p.trim()).length >= 3;
  const tokens = line.split(/\s+/);
  return tokens.length >= 3 && EMAIL_RE.test(line);
}

/** One compact line: "Nama email@x.com password", or | , ; tab separated. */
function parseCompactLine(line: string): PastedAccountDraft {
  const d = emptyDraft();
  let parts: string[];
  if (/[|;\t]/.test(line)) parts = line.split(/[|;\t]/).map((p) => p.trim()).filter(Boolean);
  else if (line.includes(",")) parts = line.split(",").map((p) => p.trim()).filter(Boolean);
  else parts = line.split(/\s+/).filter(Boolean);

  const emailIdx = parts.findIndex((p) => EMAIL_RE.test(p));
  const urlIdx = parts.findIndex((p) => URL_RE.test(p) || (DOMAIN_RE.test(p) && p.includes(".")));
  if (emailIdx > 0) {
    d.name = parts.slice(0, emailIdx).join(" ");
    d.email = parts[emailIdx]!;
    const rest = parts.slice(emailIdx + 1).filter((_, i) => emailIdx + 1 + i !== urlIdx);
    if (urlIdx > emailIdx) d.url = parts[urlIdx]!;
    if (rest.length) {
      d.password = rest[rest.length - 1]!;
      if (rest.length > 1) {
        d.username = rest.slice(0, -1).join(" ");
      }
    }
    return finish(d);
  }

  // No email anchor: name, then username (if 3+ parts), password last.
  const rest: string[] = [];
  for (const [i, part] of parts.entries()) {
    if (i === urlIdx && i > 0) d.url = part;
    else rest.push(part);
  }
  if (rest.length === 1) {
    d.name = rest[0]!;
  } else if (rest.length === 2) {
    [d.name, d.password] = rest as [string, string];
  } else if (rest.length >= 3) {
    d.name = rest[0]!;
    d.username = rest.slice(1, -1).join(" ");
    d.password = rest[rest.length - 1]!;
  }
  return finish(d);
}

function parseBlock(lines: string[]): PastedAccountDraft {
  const d = emptyDraft();
  const unlabeled: string[] = [];
  let inNotes = false;
  for (const line of lines) {
    const label = LABEL_RE.exec(line);
    if (label) {
      const field = LABELS[label[1]!.toLocaleLowerCase().replace(/\s+/g, " ")]!;
      inNotes = field === "notes";
      applyLabel(d, field, label[2]!.trim());
    } else if (inNotes) {
      appendNote(d, line);
    } else {
      unlabeled.push(line);
    }
  }

  // Unlabelled lines, in order: email line, URL line, first line is the
  // account name, a no-space line before the last one is the username,
  // the next one is the password, anything else is kept in notes with a
  // warning — never silently dropped.
  const pending: string[] = [];
  for (const line of unlabeled) {
    const email = EMAIL_RE.exec(line);
    if (email && line.replace(email[0], "").trim().length <= 2 && !d.email) {
      d.email = email[0];
    } else if ((URL_RE.test(line) || DOMAIN_RE.test(line)) && !d.url) {
      d.url = line;
    } else {
      pending.push(line);
    }
  }
  pending.forEach((line, i) => {
    const isLast = i === pending.length - 1;
    if (!d.name) {
      d.name = line;
    } else if (!d.password && (isLast || d.username || d.email)) {
      // With an identity already known (or nothing after it), this line
      // is the password/PIN.
      if (!isLast && !/\s/.test(line) && !d.username && !d.email) {
        d.username = line;
      } else {
        d.password = line;
      }
    } else if (!d.username && !/\s/.test(line)) {
      d.username = line;
    } else if (!d.password) {
      d.password = line;
    } else {
      appendNote(d, line);
      d.warnings.push("Ada baris yang tidak dikenali — dimasukkan ke catatan, periksa lagi.");
    }
  });
  return finish(d);
}

/**
 * Parse pasted notepad text into account drafts for the preview.
 * Purely local; the raw text is not retained anywhere by this function.
 */
export function parsePastedAccounts(text: string): PastedAccountDraft[] {
  const drafts: PastedAccountDraft[] = [];
  for (const block of splitBlocks(text)) {
    if (block.length === 1) {
      drafts.push(isCompactLine(block[0]!) || /\s/.test(block[0]!) ? parseCompactLine(block[0]!) : parseBlock(block));
    } else if (block.every(isCompactLine)) {
      // Several one-line entries pasted without blank lines between them.
      for (const line of block) drafts.push(parseCompactLine(line));
    } else {
      drafts.push(parseBlock(block));
    }
  }
  return drafts;
}

function identityKey(a: { name: string; username: string; email: string }): string {
  return `${a.name.trim().toLocaleLowerCase()}|${(a.username || a.email).trim().toLocaleLowerCase()}`;
}

/**
 * An existing vault entry that looks like the same account (same name and
 * same username/email), or undefined. Duplicates are only ever flagged
 * for the user to keep or skip — never overwritten silently.
 */
export function findDuplicate(
  draft: { name: string; username: string; email: string },
  existing: ReadonlyArray<Account>,
): Account | undefined {
  const key = identityKey(draft);
  if (!draft.name.trim() || !(draft.username || draft.email).trim()) return undefined;
  return existing.find((a) => identityKey(a) === key);
}
