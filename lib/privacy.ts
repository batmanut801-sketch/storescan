import type { PrivacyEntry, PrivacyLabel } from '@/store/types';

export const PRIVACY_RETRY_MS = 10 * 60_000;
const FETCH_TIMEOUT_MS = 12_000;
const BLOCK_MS = 2 * 60_000;
const MAX_ACTIVE = 2;

// Mobile Safari user agents make Apple redirect to itms-apps://, so ask for the desktop page.
const PAGE_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const TRACK_RE = /aria-label=["']Data Used to Track You["']/i;
const LINKED_RE = /aria-label=["']Data Linked to You["']/i;
const NOT_LINKED_RE = /aria-label=["']Data Not Linked to You["']/i;
const NOT_COLLECTED_RE = /aria-label=["']Data Not Collected["']/i;

/**
 * Reads the privacy label from an App Store product page.
 * 'tracks' = Data Used to Track You, 'linked' = Data Linked to You,
 * 'none' = a label with neither section, 'unknown' = no usable label.
 */
export function privacyLabelFromHtml(html: string): PrivacyLabel {
  if (TRACK_RE.test(html)) return 'tracks';
  if (LINKED_RE.test(html)) return 'linked';
  if (NOT_LINKED_RE.test(html) || NOT_COLLECTED_RE.test(html)) return 'none';
  return 'unknown';
}

/** A missing label is fetched; a failed lookup is tried again only after a pause. */
export function needsPrivacyLookup(entry: PrivacyEntry | undefined, now: number = Date.now()): boolean {
  if (!entry) return true;
  return entry.label === 'unknown' && now - entry.checkedAt >= PRIVACY_RETRY_MS;
}

let blockedUntil = 0;

/** Fetches one app's privacy label. Never throws; failures become 'unknown'. */
export async function fetchPrivacyLabel(id: string): Promise<PrivacyLabel> {
  if (Date.now() < blockedUntil) return 'unknown';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`https://apps.apple.com/us/app/id${encodeURIComponent(id)}`, {
      headers: { 'User-Agent': PAGE_UA, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: controller.signal,
    });
    if (res.status === 429 || res.status === 403) {
      blockedUntil = Date.now() + BLOCK_MS;
      return 'unknown';
    }
    if (!res.ok) return 'unknown';
    return privacyLabelFromHtml(await res.text());
  } catch {
    return 'unknown';
  } finally {
    clearTimeout(timer);
  }
}

interface Job {
  run: () => void;
}

const queue: Job[] = [];
const running = new Map<string, Promise<PrivacyLabel>>();
let active = 0;

function pump() {
  while (active < MAX_ACTIVE && queue.length > 0) {
    const job = queue.shift();
    if (!job) break;
    active += 1;
    job.run();
  }
}

/** Fetches a privacy label through a small shared queue, so a list does not flood Apple. */
export function requestPrivacyLabel(id: string): Promise<PrivacyLabel> {
  const existing = running.get(id);
  if (existing) return existing;
  const promise = new Promise<PrivacyLabel>((resolve) => {
    queue.push({
      run: () => {
        void fetchPrivacyLabel(id)
          .then((label) => {
            running.delete(id);
            resolve(label);
          })
          .finally(() => {
            active -= 1;
            pump();
          });
      },
    });
  });
  running.set(id, promise);
  pump();
  return promise;
}
