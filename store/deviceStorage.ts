import AsyncStorage from '@react-native-async-storage/async-storage';
import { defaultDatabaseDirectory, openDatabaseAsync } from 'expo-sqlite';
import Storage from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';

/**
 * Where saved data lives on iOS and Android: SQLite, through expo-sqlite/kv-store.
 * The web preview saves in the browser instead (deviceStorage.web.ts).
 *
 * Never save app data in AsyncStorage: on Android it cannot read back an entry over
 * about 2 MB ("Row too big to fit into CursorWindow") and stops saving at 6 MB in total.
 *
 * Apps made before this file saved through AsyncStorage. A key SQLite does not have
 * yet is copied once from AsyncStorage, and the AsyncStorage copy stays as it is.
 */

/** Set once a key is copied or removed: AsyncStorage's old copy is never read for it again. */
const movedMark = (key: string) => `${key}:moved-from-async-storage`;

/**
 * AsyncStorage's own database on Android is databases/RKStorage, beside the files/
 * folder expo-sqlite keeps its databases in. expo-sqlite reads values of any size.
 */
async function readAsyncStorageDatabase(key: string): Promise<string | null> {
  const match = /^(.*)\/files\/SQLite\/?$/.exec(String(defaultDatabaseDirectory));
  if (!match) throw new Error(`No AsyncStorage database next to ${String(defaultDatabaseDirectory)}.`);
  const db = await openDatabaseAsync('RKStorage', { useNewConnection: true }, `${match[1]}/databases`);
  try {
    const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM catalystLocalStorage WHERE key = ?', key);
    return row?.value ?? null;
  } finally {
    await db.closeAsync();
  }
}

async function readAsyncStorage(key: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key);
  } catch (error) {
    if (Platform.OS !== 'android') throw error;
    console.error('AsyncStorage could not read saved data, reading its database file', error);
    return readAsyncStorageDatabase(key);
  }
}

/** One operation at a time per key, so a copy from AsyncStorage cannot land after a newer save or removal. */
const queues = new Map<string, Promise<unknown>>();
function inTurn<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const result = (queues.get(key) ?? Promise.resolve()).then(operation);
  const done = result.then(
    () => undefined,
    () => undefined
  );
  queues.set(key, done);
  void done.then(() => {
    if (queues.get(key) === done) queues.delete(key);
  });
  return result;
}

export const deviceStorage = {
  getItem: (key: string) =>
    inTurn(key, async () => {
      const value = await Storage.getItemAsync(key);
      if (value !== null || (await Storage.getItemAsync(movedMark(key))) !== null) return value;
      const saved = await readAsyncStorage(key);
      if (saved === null) return null;
      await Storage.setItemAsync(key, saved);
      await Storage.setItemAsync(movedMark(key), 'true');
      return saved;
    }),
  setItem: (key: string, value: string) => inTurn(key, () => Storage.setItemAsync(key, value)),
  removeItem: (key: string) =>
    inTurn(key, async () => {
      await Storage.setItemAsync(movedMark(key), 'true');
      await Storage.removeItemAsync(key);
    }),
};
