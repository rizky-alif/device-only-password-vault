/**
 * Device biometrics via WebAuthn + the PRF extension. The authenticator
 * (fingerprint / Face Unlock / screen lock) returns a secret that only exists
 * after user verification; that secret wraps the vault key. Nothing is sent
 * to a server — WebAuthn ceremonies run entirely on the device.
 */
import { base64ToBytes, bytesToBase64, randomBytes } from "./encoding";

export type BiometricSupport = "available" | "unavailable" | "embedded";

type PrfValues = { first: BufferSource; second?: BufferSource };
type PrfInputs = { prf: { eval: PrfValues } };
type PrfOutputs = { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } } };

export class BiometricError extends Error {
  constructor(
    message: string,
    public kind: "cancelled" | "unsupported" | "failed" = "failed",
  ) {
    super(message);
    this.name = "BiometricError";
  }
}

const toB64Url = (b: Uint8Array) => bytesToBase64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64Url = (s: string) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  return base64ToBytes(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
};

const isEmbedded = () => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
};

export async function biometricSupport(): Promise<BiometricSupport> {
  if (typeof window === "undefined" || !window.PublicKeyCredential || !navigator.credentials) {
    return "unavailable";
  }
  try {
    const PKC = window.PublicKeyCredential as typeof PublicKeyCredential & {
      getClientCapabilities?: () => Promise<Record<string, boolean | undefined>>;
    };
    if (PKC.getClientCapabilities) {
      const caps = await PKC.getClientCapabilities();
      if (caps["extension:prf"] === false || caps["userVerifyingPlatformAuthenticator"] === false) {
        return "unavailable";
      }
    } else if (!(await PKC.isUserVerifyingPlatformAuthenticatorAvailable())) {
      return "unavailable";
    }
  } catch {
    return "unavailable";
  }
  return isEmbedded() ? "embedded" : "available";
}

function mapError(e: unknown): BiometricError {
  if (e instanceof BiometricError) return e;
  const name = e instanceof Error ? e.name : "";
  if (name === "NotAllowedError" || name === "AbortError") {
    return new BiometricError("Biometric check was cancelled or timed out.", "cancelled");
  }
  if (name === "SecurityError" || name === "NotSupportedError") {
    return new BiometricError(
      isEmbedded()
        ? "Biometrics can't run inside this preview. Open the app in its own tab or the installed app."
        : "This browser does not allow biometric unlock here.",
      "unsupported",
    );
  }
  return new BiometricError("Biometric unlock failed. Use your PIN or Master Password.");
}

function prfFrom(ext: PrfOutputs): Uint8Array<ArrayBuffer> | null {
  const first = ext.prf?.results?.first;
  return first ? new Uint8Array(first.slice(0)) : null;
}

/** Ask the authenticator for the PRF secret of an existing credential. */
export async function evaluatePrf(credentialId: string, prfSalt: string): Promise<Uint8Array<ArrayBuffer>> {
  try {
    const cred = (await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        allowCredentials: [{ type: "public-key", id: fromB64Url(credentialId), transports: ["internal", "hybrid"] }],
        userVerification: "required",
        timeout: 60_000,
        extensions: { prf: { eval: { first: base64ToBytes(prfSalt) } } } as PrfInputs as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
    if (!cred) throw new BiometricError("Biometric check was cancelled.", "cancelled");
    const prf = prfFrom(cred.getClientExtensionResults() as PrfOutputs);
    if (!prf) throw new BiometricError("This device's biometrics can't protect the vault key.", "unsupported");
    return prf;
  } catch (e) {
    throw mapError(e);
  }
}

/**
 * Create a device-bound credential. Returns the PRF output if the platform
 * provides it at registration; otherwise call `evaluatePrf` next.
 */
export async function registerBiometric(): Promise<{
  credentialId: string;
  prfSalt: string;
  prfOutput: Uint8Array<ArrayBuffer> | null;
}> {
  const salt = randomBytes(32);
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        rp: { name: "My Password Vault" },
        user: { id: randomBytes(16), name: "My Password Vault", displayName: "My Password Vault (this device)" },
        challenge: randomBytes(32),
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
          residentKey: "preferred",
        },
        attestation: "none",
        timeout: 60_000,
        extensions: { prf: { eval: { first: salt } } } as PrfInputs as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
    if (!cred) throw new BiometricError("Biometric setup was cancelled.", "cancelled");
    const ext = cred.getClientExtensionResults() as PrfOutputs;
    if (ext.prf?.enabled === false) {
      forgetCredential(toB64Url(new Uint8Array(cred.rawId)));
      throw new BiometricError(
        "This device's biometrics can't securely protect the vault key. Use your PIN instead.",
        "unsupported",
      );
    }
    return { credentialId: toB64Url(new Uint8Array(cred.rawId)), prfSalt: bytesToBase64(salt), prfOutput: prfFrom(ext) };
  } catch (e) {
    throw mapError(e);
  }
}

/** Best effort: tell the device's passkey manager this credential is no longer used. */
export function forgetCredential(credentialId: string) {
  try {
    const PKC = window.PublicKeyCredential as unknown as {
      signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void>;
    };
    void PKC.signalUnknownCredential?.({ rpId: location.hostname, credentialId })?.catch(() => {});
  } catch {
    /* ignore */
  }
}
