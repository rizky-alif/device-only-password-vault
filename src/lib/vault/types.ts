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
