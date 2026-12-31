import * as SecureStore from "expo-secure-store";
import Storage from "expo-sqlite/kv-store";

export function readJson<T>(key: string, fallback: T): T {
  try {
    const text = Storage.getItemSync(key);
    return text ? JSON.parse(text) as T : fallback;
  } catch {
    return fallback;
  }
}
export const writeJson = (key: string, value: unknown): void => Storage.setItemSync(key, JSON.stringify(value));

/** Device tokens and API keys. They leave this phone neither in a backup nor through a synced keychain. */
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const safe = (key: string) => key.replace(/[^A-Za-z0-9._-]/g, "_");
export const secrets = {
  get: (key: string) => SecureStore.getItemAsync(safe(key), options),
  set: (key: string, value: string) => SecureStore.setItemAsync(safe(key), value, options),
  remove: (key: string) => SecureStore.deleteItemAsync(safe(key), options),
};
