/**
 * Optional On-Device Biometric Lock for Company Vault
 *
 * Protects private business compliance PDFs (GST, PAN, Udyam, Turnover/UDIN,
 * CRACs, Bank Mandate) using Android BiometricPrompt (Fingerprint / Face / PIN)
 * and iOS Face ID / Touch ID via `expo-local-authentication`.
 *
 * Safely guards native module access behind `requireOptionalNativeModule` so
 * runtimes lacking `ExpoLocalAuthentication` (e.g. Node unit tests or older
 * dev binaries) never crash.
 */

const VAULT_LOCK_STORAGE_KEY = '@gem-mobile-companion/vault-biometric-lock-v1';

type LocalAuthMod = typeof import('expo-local-authentication');

interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface VaultBiometricStatus {
  supported: boolean;
  enrolled: boolean;
  label: string;
}

export interface VaultAuthResult {
  ok: boolean;
  error?: string;
}

let cachedLocalAuth: LocalAuthMod | null | undefined;

function hasExpoNativeModule(moduleName: string): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const core = require('expo-modules-core') as {
      requireOptionalNativeModule?: (name: string) => unknown;
    };
    if (typeof core?.requireOptionalNativeModule === 'function') {
      return Boolean(core.requireOptionalNativeModule(moduleName));
    }
  } catch {
    // Node / non-Expo test environment
  }
  return false;
}

function getLocalAuthModule(): LocalAuthMod | null {
  if (cachedLocalAuth !== undefined) return cachedLocalAuth;
  if (!hasExpoNativeModule('ExpoLocalAuthentication')) {
    cachedLocalAuth = null;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-local-authentication') as LocalAuthMod;
    cachedLocalAuth = mod && typeof mod.authenticateAsync === 'function' ? mod : null;
  } catch {
    cachedLocalAuth = null;
  }
  return cachedLocalAuth;
}

export class VaultSecurityService {
  public static readonly storageKey = VAULT_LOCK_STORAGE_KEY;
  private static storageOverride: KeyValueStorage | null = null;
  private static cachedEnabled: boolean | null = null;

  public static setStorageAdapterForTests(adapter: KeyValueStorage | null): void {
    this.storageOverride = adapter;
    this.cachedEnabled = null;
  }

  public static resetForTests(): void {
    this.cachedEnabled = null;
  }

  private static async getStorage(): Promise<KeyValueStorage | null> {
    if (this.storageOverride) return this.storageOverride;
    try {
      const mod = await import('@react-native-async-storage/async-storage');
      return (mod.default || mod) as unknown as KeyValueStorage;
    } catch {
      return null;
    }
  }

  public static async isLockEnabled(): Promise<boolean> {
    if (this.cachedEnabled !== null) return this.cachedEnabled;
    const storage = await this.getStorage();
    if (!storage) {
      this.cachedEnabled = false;
      return false;
    }
    try {
      const raw = await storage.getItem(VAULT_LOCK_STORAGE_KEY);
      this.cachedEnabled = raw === 'true';
      return this.cachedEnabled;
    } catch {
      this.cachedEnabled = false;
      return false;
    }
  }

  public static async setLockEnabled(enabled: boolean): Promise<boolean> {
    this.cachedEnabled = Boolean(enabled);
    const storage = await this.getStorage();
    if (storage) {
      await storage.setItem(VAULT_LOCK_STORAGE_KEY, enabled ? 'true' : 'false').catch(() => undefined);
    }
    return this.cachedEnabled;
  }

  public static async getBiometricStatus(): Promise<VaultBiometricStatus> {
    const LocalAuth = getLocalAuthModule();
    if (!LocalAuth) {
      return { supported: false, enrolled: false, label: 'Biometrics / Device PIN' };
    }
    try {
      const [hasHardware, isEnrolled, types] = await Promise.all([
        LocalAuth.hasHardwareAsync(),
        LocalAuth.isEnrolledAsync(),
        LocalAuth.supportedAuthenticationTypesAsync().catch(
          (): import('expo-local-authentication').AuthenticationType[] => []
        ),
      ]);
      const hasFace = types.includes(LocalAuth.AuthenticationType.FACIAL_RECOGNITION);
      const hasFinger = types.includes(LocalAuth.AuthenticationType.FINGERPRINT);
      const label =
        hasFace && hasFinger
          ? 'Face ID / Fingerprint'
          : hasFace
            ? 'Face ID / Face Unlock'
            : hasFinger
              ? 'Fingerprint'
              : 'Biometrics / Device PIN';
      return {
        supported: Boolean(hasHardware),
        enrolled: Boolean(isEnrolled),
        label,
      };
    } catch {
      return { supported: false, enrolled: false, label: 'Biometrics / Device PIN' };
    }
  }

  public static async authenticateVault(
    promptMessage: string = 'Unlock Company Document Vault'
  ): Promise<VaultAuthResult> {
    const LocalAuth = getLocalAuthModule();
    if (!LocalAuth) {
      return {
        ok: false,
        error: 'Biometric authentication requires the latest installed app build.',
      };
    }
    try {
      const result = await LocalAuth.authenticateAsync({
        promptMessage,
        cancelLabel: 'Cancel',
        fallbackLabel: 'Use Device PIN',
        disableDeviceFallback: false,
      });
      if (result.success) {
        return { ok: true };
      }
      return {
        ok: false,
        error:
          result.error === 'user_cancel' || result.error === 'system_cancel'
            ? 'Authentication cancelled.'
            : 'Could not verify biometrics or device passcode.',
      };
    } catch {
      return { ok: false, error: 'Unable to start biometric verification on this device.' };
    }
  }
}
