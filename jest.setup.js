// RNTL includes matchers compatible with the template's React version.
require('@testing-library/react-native');

// Worklets 0.10 supplies the native boundary used by Reanimated 4's Jest mock.
// Use its supported mock rather than initializing the unavailable native runtime.
jest.mock('react-native-worklets', () =>
  require('react-native-worklets/lib/module/mock')
);

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

// Saved data goes through expo-sqlite/kv-store on iOS and Android (store/deviceStorage.ts),
// and Jest has no native SQLite. Keep it in memory, as the AsyncStorage mock does.
jest.mock('expo-sqlite/kv-store', () => {
  const items = new Map();
  const Storage = {
    getItemAsync: jest.fn(async (key) => (items.has(key) ? items.get(key) : null)),
    setItemAsync: jest.fn(async (key, value) => {
      items.set(key, value);
    }),
    removeItemAsync: jest.fn(async (key) => items.delete(key)),
    getItemSync: jest.fn((key) => (items.has(key) ? items.get(key) : null)),
    setItemSync: jest.fn((key, value) => {
      items.set(key, value);
    }),
    removeItemSync: jest.fn((key) => items.delete(key)),
  };
  return { __esModule: true, default: Storage, Storage };
});
