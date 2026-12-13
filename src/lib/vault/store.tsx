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

import { allCategories, type CategoryTidySuggestion } from "./categories";
import { EMPTY_BACKUP_STATE } from "./backup";
import { readBackupState, requestPersistentStorage, writeBackupState } from "./db";
import * as quickUnlock from "./quick";
import type {
  Account,
  AccountInput,
  BackupFile,
  BackupState,
  QuickUnlockStatus,
  VaultMeta,
  VaultPrefs,
} from "./types";
import * as vault from "./vault";
import { evaluatePrf, forgetCredential } from "./webauthn";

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
  /** Device-only quick unlock state (PIN / biometrics). */
  quick: QuickUnlockStatus;
  unlockWithPin: (pin: string) => Promise<void>;
  unlockWithBiometric: () => Promise<void>;
  /** "Forgot PIN?": unlock with the Master Password and set a new PIN. */
  resetPin: (masterPassword: string, newPin: string) => Promise<void>;
  setPin: (masterPassword: string, pin: string) => Promise<void>;
  removePin: () => Promise<void>;
  setBiometric: (
    masterPassword: string,
    cred: { credentialId: string; prfSalt: string },
    prfOutput: Uint8Array<ArrayBuffer>,
  ) => Promise<void>;
  removeBiometric: () => Promise<void>;
  lock: (reason?: LockReason) => void;
  saveAccount: (input: AccountInput, existing?: Account) => Promise<Account>;
  /**
   * Save several NEW entries at once ("Tambah dari teks" preview the user
   * confirmed). Always creates fresh entries through the encrypted store
   * — never overwrites an existing account — and marks the backup changed.
   */
  saveAccounts: (inputs: AccountInput[]) => Promise<Account[]>;
  deleteAccount: (id: string) => Promise<void>;
  toggleFavorite: (account: Account) => Promise<void>;
  addCategory: (name: string) => Promise<void>;
  /**
   * Apply a confirmed "Rapikan kategori" preview: moves each listed entry
   * to its suggested category through the encrypted store and marks the
   * backup as changed. Returns how many entries actually moved. Custom
   * categories left empty are kept; the user deletes them manually.
   */
  applyCategoryTidy: (plan: CategoryTidySuggestion[]) => Promise<number>;
  removeCategory: (name: string) => Promise<void>;
  setAutoLock: (minutes: number) => Promise<void>;
  changePassword: (current: string, next: string) => Promise<void>;
  exportBackup: () => Promise<BackupFile>;
  /** Non-secret backup tracking (last backup + changed flag). */
  backupState: BackupState;
  markBackupDone: (at: number) => Promise<void>;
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
  const [quick, setQuick] = useState<QuickUnlockStatus>(quickUnlock.EMPTY_QUICK_STATUS);
  const [backupState, setBackupState] = useState<BackupState>(EMPTY_BACKUP_STATE);
  const backupStateRef = useRef<BackupState>(EMPTY_BACKUP_STATE);
  backupStateRef.current = backupState;
  // The DEK lives only in memory (non-extractable CryptoKey) while unlocked.
  const dekRef = useRef<CryptoKey | null>(null);
  const metaRef = useRef<VaultMeta | null>(null);
  metaRef.current = meta;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const exists = await vault.hasVault();
      const q = exists ? await quickUnlock.getQuickStatus() : quickUnlock.EMPTY_QUICK_STATUS;
      if (cancelled) return;
      setQuick(q);
      setStatus(exists ? "locked" : "setup");
    })()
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
    void readBackupState()
      .then((b) => setBackupState(b ?? EMPTY_BACKUP_STATE))
      .catch(() => setBackupState(EMPTY_BACKUP_STATE));
  }, []);

  const refreshQuick = useCallback(async () => {
    try {
      setQuick(await quickUnlock.getQuickStatus());
    } catch {
      /* keep previous state */
    }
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
    const markChangedSinceBackup = async () => {
      const cur = backupStateRef.current;
      if (cur.changedSinceBackup) return;
      const next: BackupState = { ...cur, changedSinceBackup: true };
      setBackupState(next);
      try {
        await writeBackupState(next);
      } catch {
        /* in-memory flag still shows the reminder this session */
      }
    };

    const persistPrefs = async (next: VaultPrefs) => {
      const { dek, meta: m } = requireDek();
      const updated = await vault.savePrefs(dek, m, next);
      setMeta(updated);
      setPrefs(next);
      await markChangedSinceBackup();
    };

    return {
      status,
      error,
      backupState,
      markBackupDone: async (at) => {
        const next: BackupState = { id: "backup-state", lastBackupAt: at, changedSinceBackup: false };
        await writeBackupState(next);
        setBackupState(next);
      },
      lockReason,
      meta,
      accounts,
      customCategories: prefs.customCategories,
      categories: allCategories(prefs.customCategories),
      setup: async (password) => {
        applyUnlocked(await vault.setupVault(password));
        await refreshQuick();
      },
      unlock: async (password) => {
        applyUnlocked(await quickUnlock.unlockWithMasterPassword(password));
        await refreshQuick();
      },
      quick,
      unlockWithPin: async (pin) => {
        try {
          applyUnlocked(await quickUnlock.unlockWithPin(pin));
        } finally {
          await refreshQuick();
        }
      },
      unlockWithBiometric: async () => {
        const cred = await quickUnlock.getBiometricCredential();
        if (!cred) throw new quickUnlock.QuickUnlockUnavailableError("Biometric unlock");
        const prf = await evaluatePrf(cred.credentialId, cred.prfSalt);
        try {
          applyUnlocked(await quickUnlock.unlockWithPrf(prf));
        } finally {
          prf.fill(0);
        }
      },
      resetPin: async (masterPassword, newPin) => {
        applyUnlocked(await quickUnlock.unlockWithMasterPassword(masterPassword, newPin));
        await refreshQuick();
      },
      setPin: async (masterPassword, pin) => {
        requireDek();
        await quickUnlock.setPin(masterPassword, pin);
        await refreshQuick();
      },
      removePin: async () => {
        await quickUnlock.removePin();
        await refreshQuick();
      },
      setBiometric: async (masterPassword, cred, prfOutput) => {
        requireDek();
        await quickUnlock.setBiometric(masterPassword, cred, prfOutput);
        await refreshQuick();
      },
      removeBiometric: async () => {
        const cred = await quickUnlock.getBiometricCredential();
        await quickUnlock.removeBiometric();
        if (cred) forgetCredential(cred.credentialId);
        await refreshQuick();
      },
      lock,
      saveAccount: async (input, existing) => {
        const { dek } = requireDek();
        const saved = await vault.saveAccount(dek, input, existing);
        setAccounts((list) => [saved, ...list.filter((a) => a.id !== saved.id)]);
        await markChangedSinceBackup();
        return saved;
      },
      saveAccounts: async (inputs) => {
        const { dek } = requireDek();
        const saved: Account[] = [];
        for (const input of inputs) {
          saved.push(await vault.saveAccount(dek, input));
        }
        if (saved.length) {
          setAccounts((list) => [...saved, ...list]);
          await markChangedSinceBackup();
        }
        return saved;
      },
      deleteAccount: async (id) => {
        requireDek();
        await vault.deleteAccount(id);
        setAccounts((list) => list.filter((a) => a.id !== id));
        await markChangedSinceBackup();
      },
      toggleFavorite: async (account) => {
        const { dek } = requireDek();
        const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = account;
        const saved = await vault.saveAccount(dek, { ...rest, favorite: !account.favorite }, account);
        setAccounts((list) => list.map((a) => (a.id === saved.id ? saved : a)));
        await markChangedSinceBackup();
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
      applyCategoryTidy: async (plan) => {
        const { dek } = requireDek();
        const moved: Account[] = [];
        for (const step of plan) {
          // Re-check against current state: the preview may be stale, and
          // an entry is only moved if it is still where the preview saw it.
          const account = accounts.find((a) => a.id === step.accountId);
          if (!account) continue;
          if (account.category.toLocaleLowerCase() !== step.from.toLocaleLowerCase()) continue;
          if (step.to.toLocaleLowerCase() === account.category.toLocaleLowerCase()) continue;
          const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = account;
          moved.push(await vault.saveAccount(dek, { ...rest, category: step.to }, account));
        }
        if (moved.length) {
          setAccounts((list) => list.map((a) => moved.find((m) => m.id === a.id) ?? a));
          await markChangedSinceBackup();
        }
        return moved.length;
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
        await markChangedSinceBackup();
      },
      exportBackup: async () => vault.exportBackup(requireDek().meta),
      restoreBackup: async (backup, verified) => {
        await vault.restoreBackup(backup);
        // Restored contents match the backup file, so they count as backed
        // up as of that file's export time (stale reminder still applies).
        const exportedAt = Date.parse(backup.exportedAt);
        const restored: BackupState = {
          id: "backup-state",
          lastBackupAt: Number.isFinite(exportedAt) ? exportedAt : Date.now(),
          changedSinceBackup: false,
        };
        try {
          await writeBackupState(restored);
        } catch {
          /* reminder will simply ask for a fresh backup */
        }
        setBackupState(restored);
        applyUnlocked(verified);
        await refreshQuick();
      },
      wipe: async () => {
        await vault.wipeVault();
        dekRef.current = null;
        setMeta(null);
        setAccounts([]);
        setPrefs({ customCategories: [] });
        setQuick(quickUnlock.EMPTY_QUICK_STATUS);
        setBackupState(EMPTY_BACKUP_STATE);
        setLockReason(null);
        setStatus("setup");
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, error, lockReason, meta, accounts, prefs, quick, backupState, lock, applyUnlocked, refreshQuick]);

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}

export function useVault() {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error("useVault must be used inside VaultProvider");
  return ctx;
}
