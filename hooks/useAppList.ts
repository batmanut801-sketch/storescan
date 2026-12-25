import { useCallback, useEffect, useMemo, useState } from 'react';
import { CATEGORIES } from '@/lib/apps';
import { fetchChart, fetchSafari, fetchSearch, RateLimitError } from '@/lib/itunes';
import { useAppStore } from '@/store/useAppStore';
import type { AppRecord } from '@/store/types';

const FRESH_MS = 10 * 60_000;

export type ListKind = 'search' | 'safari';

export function useAppList(kind: ListKind, query: string, categoryId: string) {
  const cache = useAppStore((s) => s.cache);
  const saveList = useAppStore((s) => s.saveList);
  const [debounced, setDebounced] = useState(query.trim());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 500);
    return () => clearTimeout(t);
  }, [query]);

  const genreId = CATEGORIES.find((c) => c.id === categoryId)?.genreId ?? null;
  const key =
    kind === 'safari'
      ? `safari:${debounced.toLowerCase()}`
      : debounced
        ? `q:${debounced.toLowerCase()}`
        : `chart:${genreId ?? 'all'}`;

  useEffect(() => {
    const entry = useAppStore.getState().cache[key];
    // Lists saved before ratings or ad estimates were added lack those fields, so they are fetched again.
    const complete = entry?.apps.every((a) => typeof a.ratingCount === 'number' && typeof a.likelyAdSupported === 'boolean') ?? false;
    if (tick === 0 && entry && complete && Date.now() - entry.updatedAt < FRESH_MS) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const run = async () => {
      try {
        const apps =
          kind === 'safari'
            ? await fetchSafari(debounced)
            : debounced
              ? await fetchSearch(debounced)
              : await fetchChart(genreId);
        if (!cancelled) saveList(key, apps);
      } catch (e) {
        console.error('App Store request failed', e);
        if (cancelled) return;
        setError(
          e instanceof RateLimitError
            ? e.message
            : e instanceof Error
              ? e.message
              : 'Could not reach the App Store.',
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [key, kind, debounced, genreId, saveList, tick]);

  const retry = useCallback(() => setTick((t) => t + 1), []);
  const entry = cache[key];
  const apps: AppRecord[] = useMemo(() => entry?.apps ?? [], [entry]);
  return { apps, updatedAt: entry?.updatedAt ?? null, loading, error, retry, searching: debounced !== query.trim() };
}
