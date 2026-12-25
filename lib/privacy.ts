import type { PrivacyEntry, PrivacyFailure, PrivacyLabel } from '@/store/types';

export const PRIVACY_RETRY_MS = 10 * 60_000;
const FETCH_TIMEOUT_MS = 12_000;
const BLOCK_MS = 2 * 60_000;
const MAX_ACTIVE = 2;

// Mobile Safari user agents make Apple redirect to itms-apps://, so ask for the desktop page.
const PAGE_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const DESKTOP_HEADERS = { 'User-Agent': PAGE_UA, 'Accept-Language': 'en-US,en;q=0.9' };

const TRACK_RE = /aria-label=["']Data Used to Track You["']/i;
const LINKED_RE = /aria-label=["']Data Linked to You["']/i;
const NOT_LINKED_RE = /aria-label=["']Data Not Linked to You["']/i;
const NOT_COLLECTED_RE = /aria-label=["']Data Not Collected["']/i;

/** A lookup result. On failure `label` is 'unknown' and `failure` holds the reason code. */
export interface PrivacyResult {
  label: PrivacyLabel;
  failure?: PrivacyFailure;
}

export interface PrivacyAttempt {
  url: string;
  headers?: Record<string, string>;
}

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

/**
 * The request order for one app's page:
 * 1. No custom User-Agent. On iOS the app's own User-Agent gets the normal page; a mobile
 *    Safari User-Agent gets a redirect to itms-appss://, which the app cannot follow.
 * 2. The same page with a desktop browser User-Agent.
 * 3. The English page URL with the desktop browser User-Agent.
 */
export function privacyAttempts(id: string): PrivacyAttempt[] {
  const base = `https://apps.apple.com/us/app/id${encodeURIComponent(id)}`;
  return [
    { url: base },
    { url: base, headers: DESKTOP_HEADERS },
    { url: `${base}?l=en-US`, headers: DESKTOP_HEADERS },
  ];
}

/** A missing label is fetched; a failed lookup is tried again only after a pause. */
export function needsPrivacyLookup(entry: PrivacyEntry | undefined, now: number = Date.now()): boolean {
  if (!entry) return true;
  if (entry.label !== 'unknown') return false;
  // A failed lookup saved before reason codes existed is tried again at once.
  if (!entry.failure) return true;
  return now - entry.checkedAt >= PRIVACY_RETRY_MS;
}

const APP_SCHEME_RE = /^(itms-appss?|appstore):/i;

function failureFromError(error: unknown): PrivacyFailure {
  const name = typeof error === 'object' && error !== null ? String((error as { name?: unknown }).name ?? '') : '';
  return name === 'AbortError' ? 'timeout' : 'network';
}

/**
 * Fetches one app's privacy label. Tries each request in `privacyAttempts` until a page has a
 * label. Never throws. A 403 or 429 stops at once and reports 'blocked'.
 */
export async function lookupPrivacyLabel(id: string, fetchImpl: typeof fetch = fetch): Promise<PrivacyResult> {
  let failure: PrivacyFailure = 'network';
  for (const attempt of privacyAttempts(id)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const init: RequestInit = { signal: controller.signal };
      if (attempt.headers) init.headers = attempt.headers;
      const res = await fetchImpl(attempt.url, init);
      if (res.status === 429 || res.status === 403) return { label: 'unknown', failure: 'blocked' };
      if (APP_SCHEME_RE.test((res.url ?? '').trim())) {
        failure = 'redirect';
        continue;
      }
      if (!res.ok) {
        failure = 'http';
        continue;
      }
      const label = privacyLabelFromHtml(await res.text());
      if (label !== 'unknown') return { label };
      failure = 'no-label';
    } catch (error) {
      failure = failureFromError(error);
    } finally {
      clearTimeout(timer);
    }
  }
  return { label: 'unknown', failure };
}

interface Job {
  run: () => void;
}

const queue: Job[] = [];
const running = new Map<string, Promise<PrivacyResult>>();
let active = 0;
let blockedUntil = 0;

function pump() {
  while (active < MAX_ACTIVE && queue.length > 0) {
    const job = queue.shift();
    if (!job) break;
    active += 1;
    job.run();
  }
}

/** Fetches a privacy label through a small shared queue, so a list does not flood Apple. */
export function requestPrivacyLabel(id: string): Promise<PrivacyResult> {
  const existing = running.get(id);
  if (existing) return existing;
  const promise = new Promise<PrivacyResult>((resolve) => {
    const finish = (result: PrivacyResult) => {
      running.delete(id);
      resolve(result);
      active -= 1;
      pump();
    };
    queue.push({
      run: () => {
        // After a 403 or 429, pause before asking Apple again.
        if (Date.now() < blockedUntil) {
          finish({ label: 'unknown', failure: 'blocked' });
          return;
        }
        void lookupPrivacyLabel(id)
          .then((result) => {
            if (result.failure === 'blocked') blockedUntil = Date.now() + BLOCK_MS;
            finish(result);
          })
          .catch(() => finish({ label: 'unknown', failure: 'network' }));
      },
    });
  });
  running.set(id, promise);
  pump();
  return promise;
}
