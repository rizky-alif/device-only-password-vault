import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { allCategories } from "./categories";
import { requestPersistentStorage } from "./db";
import type { Account, AccountInput, BackupFile, VaultMeta, VaultPrefs } from "./types";
import * as vault from "./vault";

export type VaultStatus = "loading" | "setup" | "locked" | "unlocked" | "error";
export type LockReason = "manual" | "inactivity" | null;

type Ctx = {
  status: VaultStatus;
  error: string | null;
  lockReason: LockReason;
  meta: VaultMeta | null;
  accounts: Account[];
  categories: string[];
  customCategories: string[];
  setup: (password: string) => Promise<void>;
  unlock: (password: string) => Promise<void>;
  lock: (reason?: LockReason) => void;
  saveAccount: (input: AccountInput, existing?: Account) => Promise<Account>;
  deleteAccount: (id: string) => Promise<void>;
  toggleFavorite: (account: Account) => Promise<void>;
  addCategory: (name: string) => Promise<void>;
  removeCategory: (name: string) => Promise<void>;
  setAutoLock: (minutes: number) => Promise<void>;
  changePassword: (current: string, next: string) => Promise<void>;
  exportBackup: () => Promise<BackupFile>;
  restoreBackup: (backup: BackupFile, verified: vault.UnlockedVault) => Promise<void>;
  wipe: () => Promise<void>;
};

const VaultContext = createContext<Ctx | null>(null);

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "touchstart", "wheel", "scroll"] as const;

export function VaultProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<VaultStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [lockReason, setLockReason] = useState<LockReason>(null);
  const [meta, setMeta] = useState<VaultMeta | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [prefs, setPrefs] = useState<VaultPrefs>({ customCategories: [] });
  // The DEK lives only in memory (non-extractable CryptoKey) while unlocked.
  const dekRef = useRef<CryptoKey | null>(null);
  const metaRef = useRef<VaultMeta | null>(null);
  metaRef.current = meta;

  useEffect(() => {
    let cancelled = false;
    vault
      .hasVault()
      .then((exists) => !cancelled && setStatus(exists ? "locked" : "setup"))
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Local storage is unavailable");
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const applyUnlocked = useCallback((v: vault.UnlockedVault) => {
    dekRef.current = v.dek;
    setMeta(v.meta);
    setAccounts(v.accounts);
    setPrefs(v.prefs);
    setLockReason(null);
    setStatus("unlocked");
    void requestPersistentStorage();
  }, []);

  const lock = useCallback((reason: LockReason = "manual") => {
    dekRef.current = null;
    setAccounts([]);
    setPrefs({ customCategories: [] });
    setLockReason(reason);
    setStatus((s) => (s === "unlocked" ? "locked" : s));
  }, []);

  const requireDek = () => {
    const dek = dekRef.current;
    const m = metaRef.current;
    if (!dek || !m) throw new Error("Vault is locked");
    return { dek, meta: m };
  };

  // Auto-lock after inactivity. Checked on an interval and on tab return so
  // throttled background timers can't keep the vault open.
  useEffect(() => {
    if (status !== "unlocked" || !meta) return;
    const timeoutMs = meta.autoLockMinutes * 60_000;
    let last = Date.now();
    const bump = () => {
      last = Date.now();
    };
    const check = () => {
      if (Date.now() - last >= timeoutMs) lock("inactivity");
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") check();
    };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    document.addEventListener("visibilitychange", onVisibility);
    const interval = window.setInterval(check, 5_000);
    return () => {
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, bump));
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(interval);
    };
  }, [status, meta, lock]);

  const value = useMemo<Ctx>(() => {
    const persistPrefs = async (next: VaultPrefs) => {
      const { dek, meta: m } = requireDek();
      const updated = await vault.savePrefs(dek, m, next);
      setMeta(updated);
      setPrefs(next);
    };

    return {
      status,
      error,
      lockReason,
      meta,
      accounts,
      customCategories: prefs.customCategories,
      categories: allCategories(prefs.customCategories),
      setup: async (password) => applyUnlocked(await vault.setupVault(password)),
      unlock: async (password) => applyUnlocked(await vault.unlockVault(password)),
      lock,
      saveAccount: async (input, existing) => {
        const { dek } = requireDek();
        const saved = await vault.saveAccount(dek, input, existing);
        setAccounts((list) => [saved, ...list.filter((a) => a.id !== saved.id)]);
        return saved;
      },
      deleteAccount: async (id) => {
        requireDek();
        await vault.deleteAccount(id);
        setAccounts((list) => list.filter((a) => a.id !== id));
      },
      toggleFavorite: async (account) => {
        const { dek } = requireDek();
        const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = account;
        const saved = await vault.saveAccount(dek, { ...rest, favorite: !account.favorite }, account);
        setAccounts((list) => list.map((a) => (a.id === saved.id ? saved : a)));
      },
      addCategory: async (name) => {
        const clean = name.trim().slice(0, 40);
        if (!clean) throw new Error("Enter a category name");
        const exists = allCategories(prefs.customCategories).some(
          (c) => c.toLocaleLowerCase() === clean.toLocaleLowerCase(),
        );
        if (exists) throw new Error("That category already exists");
        await persistPrefs({ customCategories: [...prefs.customCategories, clean] });
      },
      removeCategory: async (name) => {
        const { dek } = requireDek();
        const key = name.toLocaleLowerCase();
        const affected = accounts.filter((a) => a.category.toLocaleLowerCase() === key);
        const moved: Account[] = [];
        for (const a of affected) {
          const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = a;
          moved.push(await vault.saveAccount(dek, { ...rest, category: "Others" }, a));
        }
        if (moved.length) {
          setAccounts((list) => list.map((a) => moved.find((m) => m.id === a.id) ?? a));
        }
        await persistPrefs({
          customCategories: prefs.customCategories.filter((c) => c.toLocaleLowerCase() !== key),
        });
      },
      setAutoLock: async (minutes) => {
        const { meta: m } = requireDek();
        setMeta(await vault.saveAutoLock(m, minutes));
      },
      changePassword: async (current, next) => {
        const { meta: m } = requireDek();
        setMeta(await vault.changeMasterPassword(m, current, next));
      },
      exportBackup: async () => vault.exportBackup(requireDek().meta),
      restoreBackup: async (backup, verified) => {
        await vault.restoreBackup(backup);
        applyUnlocked(verified);
      },
      wipe: async () => {
        await vault.wipeVault();
        dekRef.current = null;
        setMeta(null);
        setAccounts([]);
        setPrefs({ customCategories: [] });
        setLockReason(null);
        setStatus("setup");
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, error, lockReason, meta, accounts, prefs, lock, applyUnlocked]);

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}

export function useVault() {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error("useVault must be used inside VaultProvider");
  return ctx;
}
