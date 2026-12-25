import { applyFilters, detectLikelyAds, DEFAULT_FILTERS, hasLikelyAds, parseApp, releaseStatus } from '@/lib/apps';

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
