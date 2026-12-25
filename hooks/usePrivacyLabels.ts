import { useEffect, useRef } from 'react';
import { needsPrivacyLookup, requestPrivacyLabel } from '@/lib/privacy';
import { useAppStore } from '@/store/useAppStore';
import type { PrivacyFailure } from '@/store/types';

export interface PrivacyProgress {
  /** True while at least one app in the list still needs a label. */
  checking: boolean;
  /** Apps in the list whose lookup is finished. */
  done: number;
  total: number;
  /** Apps in the list whose lookup failed (the label is 'unknown'). */
  failed: number;
  /** The most recent failure code, shown with the failed count. */
  failure?: PrivacyFailure;
}

/**
 * Fetches privacy labels for the given app ids when enabled. Only missing (or old failed)
 * entries are fetched; each result is saved in the store as it arrives, so the screen can
 * hide matching apps while the rest are still loading.
 */
export function usePrivacyLabels(ids: string[], enabled: boolean): PrivacyProgress {
  const privacy = useAppStore((s) => s.privacy);
  const savePrivacy = useAppStore((s) => s.savePrivacy);
  const pending = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled) return;
    for (const id of ids) {
      if (pending.current.has(id) || !needsPrivacyLookup(privacy[id])) continue;
      pending.current.add(id);
      void requestPrivacyLabel(id)
        .then((result) => savePrivacy(id, result.label, result.failure))
        .finally(() => pending.current.delete(id));
    }
  }, [ids, enabled, privacy, savePrivacy]);

  if (!enabled || ids.length === 0) return { checking: false, done: 0, total: 0, failed: 0 };

  let done = 0;
  let failed = 0;
  let failure: PrivacyFailure | undefined;
  let failureAt = -1;
  let checking = false;
  for (const id of ids) {
    const entry = privacy[id];
    if (needsPrivacyLookup(entry)) checking = true;
    else done += 1;
    if (entry?.label === 'unknown') {
      failed += 1;
      if (entry.failure && entry.checkedAt >= failureAt) {
        failure = entry.failure;
        failureAt = entry.checkedAt;
      }
    }
  }
  return { checking, done, total: ids.length, failed, failure };
}
