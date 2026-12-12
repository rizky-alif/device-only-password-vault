export type EncryptedBlob = {
  /** base64 96-bit IV, unique per encryption */
  iv: string;
  /** base64 AES-256-GCM ciphertext (includes auth tag) */
  ct: string;
};

export type KdfParams = {
  name: "argon2id";
  salt: string; // base64, 16 bytes
  memoryKiB: number;
  iterations: number;
  parallelism: number;
  hashLength: 32;
};

export type VaultMeta = {
  id: "vault";
  version: 1;
  kdf: KdfParams;
  /** DEK encrypted by the Master-Password-derived KEK */
  wrappedDek: EncryptedBlob;
  /** Encrypted preferences (custom categories) */
  prefs: EncryptedBlob;
  /** Non-sensitive UI setting */
  autoLockMinutes: number;
  createdAt: number;
  updatedAt: number;
};

export type EncryptedRecord = EncryptedBlob & { id: string };

/**
 * Non-secret backup tracking, stored as its own IndexedDB `meta` record.
 * Never exported inside a backup file; cleared on restore/wipe.
 */
export type BackupState = {
  id: "backup-state";
  /** Epoch ms of the last completed export, or null if never backed up. */
  lastBackupAt: number | null;
  /** True when vault contents changed after the last completed backup. */
  changedSinceBackup: boolean;
};

export type PersistentStorageStatus = "persisted" | "not-persisted" | "unsupported";

export type Account = {
  id: string;
  name: string;
  username: string;
  email: string;
  password: string;
  url: string;
  category: string;
  notes: string;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
};

export type AccountInput = Omit<Account, "id" | "createdAt" | "updatedAt">;

export type VaultPrefs = {
  customCategories: string[];
};

export type BackupFile = {
  format: "my-password-vault-backup";
  version: 1;
  exportedAt: string;
  meta: VaultMeta;
  records: EncryptedRecord[];
};

/**
 * Device-only quick unlock data. Stored in its own IndexedDB store so it is
 * never part of an exported backup, and cleared on restore/wipe.
 */
export type QuickUnlockRecord = {
  id: "quick";
  /** Non-extractable AES-GCM key bound to this browser profile */
  deviceKey: CryptoKey;
  pin: {
    kdf: KdfParams;
    /** DEK wrapped by the PIN-derived key, then sealed with deviceKey */
    wrappedDek: EncryptedBlob;
    failedAttempts: number;
  } | null;
  biometric: {
    /** base64url WebAuthn credential id */
    credentialId: string;
    /** base64 PRF salt passed to the authenticator */
    prfSalt: string;
    /** DEK wrapped by the PRF-derived key, then sealed with deviceKey */
    wrappedDek: EncryptedBlob;
    createdAt: number;
  } | null;
};

export type QuickUnlockStatus = {
  pinEnabled: boolean;
  pinLocked: boolean;
  pinAttemptsLeft: number;
  biometricEnabled: boolean;
};
