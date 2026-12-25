import { useEffect, useRef } from 'react';
import { needsPrivacyLookup, requestPrivacyLabel } from '@/lib/privacy';
import { useAppStore } from '@/store/useAppStore';

/**
 * Fetches privacy labels for the given app ids when enabled. Only missing (or old failed)
 * entries are fetched; each result is saved in the store, so an app is not fetched again.
 * Returns true while an app in the list still needs a label.
 */
export function usePrivacyLabels(ids: string[], enabled: boolean): boolean {
  const privacy = useAppStore((s) => s.privacy);
  const savePrivacy = useAppStore((s) => s.savePrivacy);
  const pending = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled) return;
    for (const id of ids) {
      if (pending.current.has(id) || !needsPrivacyLookup(privacy[id])) continue;
      pending.current.add(id);
      void requestPrivacyLabel(id)
        .then((label) => savePrivacy(id, label))
        .finally(() => pending.current.delete(id));
    }
  }, [ids, enabled, privacy, savePrivacy]);

  return enabled && ids.some((id) => needsPrivacyLookup(privacy[id]));
}
