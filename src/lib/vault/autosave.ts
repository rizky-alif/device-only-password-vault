import type { Account, AccountInput } from "./types";

/**
 * "Auto-save pintar" controller for the account entry form.
 *
 * The draft lives only in memory here; every save goes through the injected
 * store APIs, which encrypt before writing to IndexedDB. Nothing in this
 * module persists plaintext anywhere (no localStorage, no logs).
 *
 * Rules:
 * - Only saves when the trimmed name AND the password are non-empty.
 * - Debounces ~1s after the last change; rapid edits coalesce.
 * - First save creates the entry, later saves update the same id.
 * - Clearing name/password after a save never deletes the saved entry;
 *   auto-save just pauses until the draft is valid again.
 * - Undo reverses the latest save: a first save is removed, an edit save
 *   restores the previous field values through the same encrypted path.
 */

export type AutosaveStatus =
  | "idle" // nothing valid to save yet (new, incomplete draft)
  | "pending" // valid changes waiting for the debounce
  | "saving"
  | "saved"
  | "invalid" // was saved before, current draft is incomplete; entry kept
  | "unsaved" // after undo: draft kept in the form, not stored
  | "error";

export type AutosaveUndo =
  { kind: "create"; account: Account } | { kind: "edit"; account: Account; previous: AccountInput };

export type AutosaveOptions = {
  save: (input: AccountInput, existing?: Account) => Promise<Account>;
  remove: (id: string) => Promise<void>;
  /** The entry being edited, if any. */
  initial?: Account | undefined;
  delayMs?: number;
  onState?: (status: AutosaveStatus) => void;
  /** Called after each successful save with the undo snapshot for it. */
  onSaved?: (undo: AutosaveUndo) => void;
  /** Called after a successful undo; `restored` is set for edit undos. */
  onUndo?: (restored: AccountInput | null) => void;
  onError?: (error: unknown) => void;
};

export const AUTOSAVE_DELAY_MS = 1000;

export function normalizeInput(input: AccountInput): AccountInput {
  return {
    ...input,
    name: input.name.trim(),
    username: input.username.trim(),
    email: input.email.trim(),
    url: input.url.trim(),
    // password and notes are kept exactly as typed
  };
}

export function isAutosavable(input: AccountInput): boolean {
  return input.name.trim().length > 0 && input.password.length > 0;
}

export function inputOf(account: Account): AccountInput {
  const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...rest } = account;
  return rest;
}

const keyOf = (input: AccountInput) => JSON.stringify(normalizeInput(input));

export class AccountAutosave {
  private readonly opts: AutosaveOptions;
  private readonly delayMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private latest: AccountInput | null = null;
  private savedAccount: Account | null;
  private lastSavedKey: string | null;
  private suppressedKey: string | null = null;
  private undoSnapshot: AutosaveUndo | null = null;
  private inFlight: Promise<void> | null = null;
  private disposed = false;
  status: AutosaveStatus;

  constructor(opts: AutosaveOptions) {
    this.opts = opts;
    this.delayMs = opts.delayMs ?? AUTOSAVE_DELAY_MS;
    this.savedAccount = opts.initial ?? null;
    this.lastSavedKey = opts.initial ? keyOf(inputOf(opts.initial)) : null;
    this.status = opts.initial ? "saved" : "idle";
  }

  get savedId(): string | null {
    return this.savedAccount?.id ?? null;
  }

  get canUndo(): boolean {
    return this.undoSnapshot !== null;
  }

  private setStatus(status: AutosaveStatus) {
    if (this.status === status) return;
    this.status = status;
    this.opts.onState?.(status);
  }

  private clearTimer() {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private isDirty(): boolean {
    if (!this.latest || !isAutosavable(this.latest)) return false;
    const key = keyOf(this.latest);
    return key !== this.lastSavedKey && key !== this.suppressedKey;
  }

  /** Feed every form change here. */
  update(input: AccountInput) {
    if (this.disposed) return;
    this.latest = input;
    if (!isAutosavable(input)) {
      this.clearTimer();
      // Never delete an already-saved entry just because the draft was
      // cleared; pause and report the state honestly.
      this.setStatus(this.lastSavedKey ? "invalid" : "idle");
      return;
    }
    const key = keyOf(input);
    if (key === this.lastSavedKey) {
      this.clearTimer();
      this.suppressedKey = null;
      this.setStatus("saved");
      return;
    }
    if (key === this.suppressedKey) {
      this.clearTimer();
      this.setStatus("unsaved");
      return;
    }
    this.suppressedKey = null;
    this.setStatus("pending");
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.runSave();
    }, this.delayMs);
  }

  private async runSave(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (!this.isDirty() || !this.latest) return;
    const snapshot = normalizeInput(this.latest);
    const previous = this.savedAccount ? inputOf(this.savedAccount) : null;
    const existing = this.savedAccount ?? undefined;
    this.setStatus("saving");
    this.inFlight = (async () => {
      try {
        const saved = await this.opts.save(snapshot, existing);
        this.savedAccount = saved;
        this.lastSavedKey = keyOf(inputOf(saved));
        this.undoSnapshot = previous
          ? { kind: "edit", account: saved, previous }
          : { kind: "create", account: saved };
        this.opts.onSaved?.(this.undoSnapshot);
        if (this.isDirty()) {
          // Typed more while saving: debounce the next save as usual.
          this.setStatus("pending");
          this.clearTimer();
          if (!this.disposed) {
            this.timer = setTimeout(() => {
              this.timer = null;
              void this.runSave();
            }, this.delayMs);
          }
        } else if (this.latest && !isAutosavable(this.latest)) {
          this.setStatus("invalid");
        } else {
          this.setStatus("saved");
        }
      } catch (error) {
        // Surface it; the next change (or flush) retries.
        this.setStatus("error");
        this.opts.onError?.(error);
      } finally {
        this.inFlight = null;
      }
    })();
    return this.inFlight;
  }

  /**
   * Save immediately if there is a valid pending draft.
   * Returns the saved account, or null if there was nothing valid to save.
   */
  async flush(): Promise<Account | null> {
    this.clearTimer();
    // Loop in case the draft changed while a save was in flight.
    while (this.isDirty()) {
      await this.runSave();
      if (this.status === "error") break;
    }
    if (this.inFlight) await this.inFlight;
    return this.savedAccount;
  }

  /** Reverse the latest auto-save. Returns false if there is nothing to undo. */
  async undo(): Promise<boolean> {
    const snapshot = this.undoSnapshot;
    if (!snapshot || this.inFlight) return false;
    this.clearTimer();
    this.undoSnapshot = null;
    this.setStatus("saving");
    try {
      if (snapshot.kind === "create") {
        await this.opts.remove(snapshot.account.id);
        this.savedAccount = null;
        this.lastSavedKey = null;
        // Keep the draft in the form, but don't immediately re-save it;
        // the next edit re-creates the entry.
        this.suppressedKey = this.latest ? keyOf(this.latest) : null;
        this.setStatus("unsaved");
        this.opts.onUndo?.(null);
      } else {
        const restored = await this.opts.save(
          normalizeInput(snapshot.previous),
          this.savedAccount ?? snapshot.account,
        );
        this.savedAccount = restored;
        this.lastSavedKey = keyOf(inputOf(restored));
        this.suppressedKey = this.latest ? keyOf(this.latest) : null;
        this.setStatus("saved");
        this.opts.onUndo?.(normalizeInput(snapshot.previous));
      }
      return true;
    } catch (error) {
      this.undoSnapshot = snapshot; // allow retrying the undo
      this.setStatus("error");
      this.opts.onError?.(error);
      return false;
    }
  }

  /**
   * Flush a pending valid draft when the form closes/unmounts.
   * If the vault has locked in the meantime the save rejects and the
   * in-memory draft is simply dropped — never persisted as plaintext.
   */
  async dispose(): Promise<void> {
    this.disposed = true;
    await this.flush();
  }
}
