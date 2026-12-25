import { persist } from 'zustand/middleware';
import { createWithEqualityFn } from 'zustand/traditional';
import { startFreshForEachAccount } from './account';
import { appStorage, trackLoading, useStorageStatus } from './storage';
import type { AppRecord, CacheEntry, Preferences, PrivacyEntry, PrivacyFailure, PrivacyLabel } from './types';

const MAX_CACHE = 14;

interface PreferencesSlice {
  preferences: Preferences;
  cache: Record<string, CacheEntry>;
  saveList: (key: string, apps: AppRecord[]) => void;
  privacy: Record<string, PrivacyEntry>;
  savePrivacy: (id: string, label: PrivacyLabel, failure?: PrivacyFailure) => void;
  bookmarks: AppRecord[];
  toggleBookmark: (app: AppRecord) => void;
}

export type AppStore = PreferencesSlice;

// Every field is saved, so a field you add is kept after the app closes. To keep a field
// only while the app is open (a scratch pad, a half-typed form), leave it out:
// partialize: ({ draft, ...saved }) => saved.
// Loading and save status is in useStorageStatus (store/storage.ts), which the storage below
// reports to.
// Keep createWithEqualityFn: with plain create, a selector that returns a new array or
// object (s.items.filter(...), s.byId[id] ?? []) crashes its screen with "Maximum update
// depth exceeded". Still select stored fields and derive lists with useMemo.
export const useAppStore = createWithEqualityFn<AppStore>()(
  persist(
    (set) => ({
      preferences: {},
      cache: {},
      privacy: {},
      savePrivacy: (id, label, failure) =>
        set((state) => {
          const prev = state.privacy[id];
          if (prev && prev.label === label && label !== 'unknown') return state;
          const entry: PrivacyEntry = { label, checkedAt: Date.now() };
          if (label === 'unknown' && failure) entry.failure = failure;
          return { privacy: { ...state.privacy, [id]: entry } };
        }),
      bookmarks: [],
      toggleBookmark: (app) =>
        set((state) =>
          state.bookmarks.some((b) => b.id === app.id)
            ? { bookmarks: state.bookmarks.filter((b) => b.id !== app.id) }
            : { bookmarks: [app, ...state.bookmarks] },
        ),
      saveList: (key, apps) =>
        set((state) => {
          const next = { ...state.cache, [key]: { key, apps, updatedAt: Date.now() } };
          const keys = Object.keys(next).sort((a, b) => next[b].updatedAt - next[a].updatedAt);
          for (const old of keys.slice(MAX_CACHE)) delete next[old];
          return { cache: next };
        }),
    }),
    {
      name: 'app-storage',
      storage: appStorage(),
      onRehydrateStorage: trackLoading,
    }
  )
);

// When a different person signs in, or the person signs out, the store goes back to its
// initial state, so the next person never sees what the last one kept (store/account.ts).
startFreshForEachAccount(useAppStore);

/** For a Retry button when useStorageStatus has phase 'error'. */
export const retryLoading = () => {
  // Reading again once loaded would replace changes that are still unsaved.
  if (useStorageStatus.getState().phase === 'error') void useAppStore.persist.rehydrate();
};

/** For a Retry button when useStorageStatus has saveFailed: saves the current data again. */
export const retrySaving = () => useAppStore.setState({});
