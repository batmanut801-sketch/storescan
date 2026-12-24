import { dedupe, parseApp } from '@/lib/apps';
import type { AppRecord } from '@/store/types';

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20; // Apple documents about 20 calls a minute
const stamps: number[] = [];
const DEFAULT_WAIT_MS = 60_000;

export class RateLimitError extends Error {
  retryAt: number;
  constructor(retryAt: number) {
    super('The App Store asked for fewer requests. Try again in a moment.');
    this.retryAt = retryAt;
  }
}

let blockedUntil = 0;
let chain: Promise<unknown> = Promise.resolve();

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function limited<T>(url: string): Promise<T> {
  const run = async (): Promise<T> => {
    if (Date.now() < blockedUntil) throw new RateLimitError(blockedUntil);
    while (stamps.length > 0 && Date.now() - stamps[0] >= WINDOW_MS) stamps.shift();
    if (stamps.length >= MAX_PER_WINDOW) await sleep(stamps[0] + WINDOW_MS - Date.now());
    stamps.push(Date.now());
    const res = await fetch(url);
    if (res.status === 403 || res.status === 429) {
      const after = Number(res.headers.get('Retry-After'));
      blockedUntil = Date.now() + (after > 0 ? after * 1000 : DEFAULT_WAIT_MS);
      throw new RateLimitError(blockedUntil);
    }
    if (!res.ok) throw new Error(`The App Store answered with an error (${res.status}).`);
    return (await res.json()) as T;
  };
  const next = chain.then(run, run);
  chain = next.catch(() => undefined);
  return next;
}

interface LookupResponse {
  results?: Parameters<typeof parseApp>[0][];
}

interface RssResponse {
  feed?: { entry?: { id?: { attributes?: { 'im:id'?: string } } }[] };
}

export async function searchApps(term: string, limit = 50): Promise<AppRecord[]> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=software&country=us&limit=${limit}`;
  const data = await limited<LookupResponse>(url);
  const apps = (data.results ?? []).map((r, i) => parseApp(r, i + 1));
  return apps.filter((a): a is AppRecord => a !== null);
}

export async function lookupApps(ids: string[]): Promise<AppRecord[]> {
  if (ids.length === 0) return [];
  const data = await limited<LookupResponse>(
    `https://itunes.apple.com/lookup?id=${ids.join(',')}&country=us`,
  );
  const byId = new Map<string, AppRecord>();
  for (const r of data.results ?? []) {
    const a = parseApp(r, 0);
    if (a) byId.set(a.id, a);
  }
  return ids.flatMap((id) => {
    const a = byId.get(id);
    return a ? [a] : [];
  });
}

async function chartIds(kind: 'topfreeapplications' | 'toppaidapplications', genreId: string | null) {
  const genre = genreId ? `/genre=${genreId}` : '';
  const data = await limited<RssResponse>(
    `https://itunes.apple.com/us/rss/${kind}/limit=50${genre}/json`,
  );
  return (data.feed?.entry ?? []).flatMap((e) => {
    const id = e.id?.attributes?.['im:id'];
    return id ? [id] : [];
  });
}

/** Top free and top paid charts for a category, interleaved into one ranked list. */
export async function fetchChart(genreId: string | null): Promise<AppRecord[]> {
  const [freeRes, paidRes] = await Promise.allSettled([
    chartIds('topfreeapplications', genreId),
    chartIds('toppaidapplications', genreId),
  ]);
  if (freeRes.status === 'rejected' && paidRes.status === 'rejected') throw freeRes.reason;
  const free = freeRes.status === 'fulfilled' ? freeRes.value : [];
  const paid = paidRes.status === 'fulfilled' ? paidRes.value : [];
  const order: string[] = [];
  for (let i = 0; i < Math.max(free.length, paid.length); i++) {
    if (free[i]) order.push(free[i]);
    if (paid[i]) order.push(paid[i]);
  }
  const unique = [...new Set(order)];
  const apps = await lookupApps(unique);
  if (apps.length === 0) throw new Error('The App Store returned no apps for this chart.');
  return dedupe(apps);
}

export async function fetchSearch(query: string): Promise<AppRecord[]> {
  return dedupe(await searchApps(query, 100));
}

export async function fetchSafari(query: string): Promise<AppRecord[]> {
  const q = query.trim();
  const terms = q ? [`${q} safari extension`, q] : ['safari extension', 'safari content blocker'];
  const all: AppRecord[] = [];
  for (const t of terms) all.push(...(await searchApps(t, 100)));
  return dedupe(all.filter((a) => a.safari));
}
