import { AD_REASON_TEXT, adEstimate, applyFilters, detectLikelyAds, DEFAULT_FILTERS, hasLikelyAds, parseApp, releaseStatus } from '@/lib/apps';
import { lookupPrivacyLabel, needsPrivacyLookup, privacyLabelFromHtml } from '@/lib/privacy';
import type { PrivacyEntry } from '@/store/types';

const day = 86_400_000;
const now = Date.now();
const iso = (d: number) => new Date(now - d * day).toISOString();
const mk = (id: number, rel: number, upd: number, price: number, genre = 'Utilities') =>
  parseApp({ trackId: id, trackName: `A${id}`, releaseDate: iso(rel), currentVersionReleaseDate: iso(upd), price, primaryGenreName: genre, description: 'Safari extension for blocking' }, id)!;

test('status, sort and pricing filters', () => {
  const apps = [mk(1, 10, 10, 0), mk(2, 20, 2, 4.99), mk(3, 900, 5, 0), mk(4, 900, 800, 2)];
  expect(releaseStatus(apps[0])).toBe('new');
  expect(releaseStatus(apps[1])).toBe('new_updated');
  expect(releaseStatus(apps[2])).toBe('older_updated');
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, sort: 'newest' }).map((a) => a.id)).toEqual(['1', '2', '3', '4']);
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, sort: 'oldest' })[0].id).toBe('3');
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, sort: 'newest', basis: 'updated' })[0].id).toBe('2');
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, pricing: 'one_time' }).map((a) => a.id)).toEqual(['2', '4']);
  expect(apps[0].safari).toBe(true);
});

test('New Releases includes updated new releases', () => {
  const apps = [mk(1, 10, 10, 0), mk(2, 20, 2, 0), mk(3, 900, 5, 0)];
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, release: 'new' }).map((a) => a.id)).toEqual(['1', '2']);
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, release: 'new_updated' }).map((a) => a.id)).toEqual(['2']);
});

test('ad estimate uses free price and listing wording', () => {
  expect(detectLikelyAds('This app is ad-supported and free to use.', 0)).toBe(true);
  expect(detectLikelyAds('Free with ads. Upgrade to remove ads.', 0)).toBe(true);
  expect(detectLikelyAds('Watch a short ad to earn coins.', 0)).toBe(true);
  expect(detectLikelyAds('Contains banner advertisements.', 0)).toBe(true);
  expect(detectLikelyAds('Supported by advertising.', 0)).toBe(true);
  expect(detectLikelyAds('No ads and no tracking. Ad-free.', 0)).toBe(false);
  expect(detectLikelyAds('Works without ads or registration.', 0)).toBe(false);
  expect(detectLikelyAds('Never shows ads.', 0)).toBe(false);
  expect(detectLikelyAds('Ad-supported version.', 4.99)).toBe(false);
  expect(detectLikelyAds('A focused paid app.', 2.99)).toBe(false);
});

test('hide ads filter works with the other filters', () => {
  const withAds = parseApp({ trackId: 10, trackName: 'Free Ads', releaseDate: iso(10), price: 0, primaryGenreName: 'Utilities', description: 'Free with ads.' }, 0)!;
  const clean = parseApp({ trackId: 11, trackName: 'Clean Free', releaseDate: iso(10), price: 0, primaryGenreName: 'Utilities', description: 'No ads. Ad-free.' }, 0)!;
  const paid = parseApp({ trackId: 12, trackName: 'Paid', releaseDate: iso(10), price: 2.99, primaryGenreName: 'Utilities', description: 'Contains no third-party ads.' }, 0)!;
  const paidWithAdWords = parseApp({ trackId: 13, trackName: 'Paid Ads', releaseDate: iso(10), price: 2.99, primaryGenreName: 'Finance', description: 'Ad-supported version.' }, 0)!;
  const apps = [withAds, clean, paid, paidWithAdWords];
  expect(withAds.likelyAdSupported).toBe(true);
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, hideAds: true }).map((a) => a.id)).toEqual(['11', '12', '13']);
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, hideAds: true, pricing: 'free' }).map((a) => a.id)).toEqual(['11']);
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, hideAds: true, pricing: 'one_time' }).map((a) => a.id)).toEqual(['12', '13']);
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, hideAds: true, query: 'clean' }).map((a) => a.id)).toEqual(['11']);
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, hideAds: true, categoryId: 'finance' }).map((a) => a.id)).toEqual(['13']);
  const oldSaved = { ...withAds };
  delete oldSaved.likelyAdSupported;
  expect(hasLikelyAds(oldSaved)).toBe(true);
});

test('privacy labels map to an ad signal with a reason', () => {
  expect(adEstimate(mk(1, 10, 10, 0), 'tracks')).toEqual({ likelyAds: true, reason: 'tracks', source: 'privacy' });
  expect(adEstimate(mk(1, 10, 10, 2.99), 'linked')).toEqual({ likelyAds: true, reason: 'linked', source: 'privacy' });
  expect(adEstimate(mk(1, 10, 10, 0), 'none')).toEqual({ likelyAds: false, source: 'privacy' });
  expect(AD_REASON_TEXT).toEqual({ tracks: 'tracks you', linked: 'linked data', text: 'text says ads' });
});

test('failed privacy lookup uses listing text and marks the source unknown', () => {
  const textAds = parseApp({ trackId: 1, trackName: 'Ads', releaseDate: iso(10), price: 0, description: 'Free with ads.' }, 0)!;
  const clean = parseApp({ trackId: 2, trackName: 'Clean', releaseDate: iso(10), price: 0, description: 'No ads.' }, 0)!;
  expect(adEstimate(textAds, 'unknown')).toEqual({ likelyAds: true, reason: 'text', source: 'unknown' });
  expect(adEstimate(clean, 'unknown')).toEqual({ likelyAds: false, source: 'unknown' });
  expect(adEstimate(textAds)).toEqual({ likelyAds: true, reason: 'text', source: 'text' });
  expect(adEstimate(textAds, 'none').likelyAds).toBe(false);
  expect(adEstimate(textAds, 'tracks').reason).toBe('tracks');
});

test('privacy label parsing and retry timing', () => {
  expect(privacyLabelFromHtml('<div aria-label="Data Used to Track You"></div><div aria-label="Data Linked to You"></div>')).toBe('tracks');
  expect(privacyLabelFromHtml('<div aria-label="Data Linked to You"></div><div aria-label="Data Not Linked to You"></div>')).toBe('linked');
  expect(privacyLabelFromHtml('<div aria-label="Data Not Linked to You"></div>')).toBe('none');
  expect(privacyLabelFromHtml('<div aria-label="Data Not Collected"></div>')).toBe('none');
  expect(privacyLabelFromHtml('<p>Data Linked to You is in the description only</p>')).toBe('unknown');
  expect(privacyLabelFromHtml('<p>No privacy label here</p>')).toBe('unknown');
  const now = Date.now();
  expect(needsPrivacyLookup(undefined, now)).toBe(true);
  expect(needsPrivacyLookup({ label: 'tracks', checkedAt: now - 30 * day }, now)).toBe(false);
  expect(needsPrivacyLookup({ label: 'unknown', checkedAt: now, failure: 'no-label' }, now)).toBe(false);
  expect(needsPrivacyLookup({ label: 'unknown', checkedAt: now - 11 * 60_000, failure: 'no-label' }, now)).toBe(true);
  // A failed lookup saved before failure codes existed is tried again at once.
  expect(needsPrivacyLookup({ label: 'unknown', checkedAt: now }, now)).toBe(true);
});

test('hide ads combines privacy labels with listing text and other filters', () => {
  const textAds = parseApp({ trackId: 20, trackName: 'Text Ads', releaseDate: iso(10), price: 0, description: 'Free with ads.' }, 0)!;
  const plain = parseApp({ trackId: 21, trackName: 'Plain', releaseDate: iso(10), price: 0, description: 'A simple tool.' }, 0)!;
  const paidTracked = parseApp({ trackId: 22, trackName: 'Paid Tracked', releaseDate: iso(10), price: 2.99, description: 'A focused tool.' }, 0)!;
  const linkedFree = parseApp({ trackId: 23, trackName: 'Linked Free', releaseDate: iso(10), price: 0, description: 'A chat app.' }, 0)!;
  const cleanTextAds = parseApp({ trackId: 24, trackName: 'Old Ads', releaseDate: iso(10), price: 0, description: 'Free with ads.' }, 0)!;
  const apps = [textAds, plain, paidTracked, linkedFree, cleanTextAds];
  const now = Date.now();
  const privacy: Record<string, PrivacyEntry> = {
    '20': { label: 'none', checkedAt: now },
    '21': { label: 'unknown', checkedAt: now },
    '22': { label: 'tracks', checkedAt: now },
    '23': { label: 'linked', checkedAt: now },
    '24': { label: 'unknown', checkedAt: now },
  };
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, hideAds: true }, now, privacy).map((a) => a.id)).toEqual(['20', '21']);
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, hideAds: true, pricing: 'free' }, now, privacy).map((a) => a.id)).toEqual(['20', '21']);
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, hideAds: true, pricing: 'one_time' }, now, privacy)).toEqual([]);
  expect(applyFilters(apps, { ...DEFAULT_FILTERS, hideAds: true }, now).map((a) => a.id)).toEqual(['21', '22', '23']);
});

const NO_LABEL_PAGE = '<html><body>No privacy label</body></html>';
const page = (body: string, init: { status?: number; url?: string } = {}): Response => {
  const status = init.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    url: init.url ?? 'https://apps.apple.com/us/app/test/id1',
    text: async () => body,
  } as unknown as Response;
};

test('privacy fetch tries the plain request, then the desktop User-Agent, then the English URL', async () => {
  const fetchFn = jest.fn()
    .mockResolvedValueOnce(page(NO_LABEL_PAGE))
    .mockResolvedValueOnce(page(NO_LABEL_PAGE))
    .mockResolvedValueOnce(page('<div aria-label="Data Used to Track You"></div>'));
  const result = await lookupPrivacyLabel('310633997', fetchFn as unknown as typeof fetch);
  expect(result).toEqual({ label: 'tracks' });
  expect(fetchFn).toHaveBeenCalledTimes(3);
  const calls = fetchFn.mock.calls;
  expect(calls[0][0]).toBe('https://apps.apple.com/us/app/id310633997');
  expect((calls[0][1] as RequestInit).headers).toBeUndefined();
  expect(calls[1][0]).toBe('https://apps.apple.com/us/app/id310633997');
  expect(((calls[1][1] as RequestInit).headers as Record<string, string>)['User-Agent']).toMatch(/Macintosh/);
  expect(calls[2][0]).toBe('https://apps.apple.com/us/app/id310633997?l=en-US');
  expect(((calls[2][1] as RequestInit).headers as Record<string, string>)['User-Agent']).toMatch(/Macintosh/);
});

test('privacy fetch stops at the first page with a label', async () => {
  const fetchFn = jest.fn().mockResolvedValueOnce(page('<div aria-label="Data Not Collected"></div>'));
  const result = await lookupPrivacyLabel('42', fetchFn as unknown as typeof fetch);
  expect(result).toEqual({ label: 'none' });
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect((fetchFn.mock.calls[0][1] as RequestInit).headers).toBeUndefined();
});

test('privacy fetch treats a redirect to the App Store app or a failed request as a failure and retries', async () => {
  const fetchFn = jest.fn()
    .mockResolvedValueOnce(page('', { url: 'itms-appss://apps.apple.com/us/app/id42' }))
    .mockRejectedValueOnce(new TypeError('Unsupported URL'))
    .mockResolvedValueOnce(page('<div aria-label="Data Linked to You"></div>'));
  const result = await lookupPrivacyLabel('42', fetchFn as unknown as typeof fetch);
  expect(result).toEqual({ label: 'linked' });
  expect(fetchFn).toHaveBeenCalledTimes(3);
  expect(fetchFn.mock.calls.map((c) => c[0])).toEqual([
    'https://apps.apple.com/us/app/id42',
    'https://apps.apple.com/us/app/id42',
    'https://apps.apple.com/us/app/id42?l=en-US',
  ]);
  expect(((fetchFn.mock.calls[1][1] as RequestInit).headers as Record<string, string>)['User-Agent']).toMatch(/Macintosh/);
});

test('privacy lookup failures return a reason code and 403 or 429 stops at once', async () => {
  const noLabel = jest.fn().mockResolvedValue(page(NO_LABEL_PAGE));
  expect(await lookupPrivacyLabel('7', noLabel as unknown as typeof fetch)).toEqual({ label: 'unknown', failure: 'no-label' });
  expect(noLabel).toHaveBeenCalledTimes(3);
  const timedOut = jest.fn().mockRejectedValue(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
  expect(await lookupPrivacyLabel('7', timedOut as unknown as typeof fetch)).toEqual({ label: 'unknown', failure: 'timeout' });
  expect(timedOut).toHaveBeenCalledTimes(3);
  const serverError = jest.fn().mockResolvedValue(page('', { status: 500 }));
  expect(await lookupPrivacyLabel('7', serverError as unknown as typeof fetch)).toEqual({ label: 'unknown', failure: 'http' });
  for (const status of [403, 429]) {
    const blocked = jest.fn().mockResolvedValue(page('', { status }));
    expect(await lookupPrivacyLabel('7', blocked as unknown as typeof fetch)).toEqual({ label: 'unknown', failure: 'blocked' });
    expect(blocked).toHaveBeenCalledTimes(1);
  }
});
