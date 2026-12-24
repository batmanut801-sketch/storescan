import { applyFilters, DEFAULT_FILTERS, parseApp, releaseStatus } from '@/lib/apps';

const day = 86_400_000;
const iso = (d: number) => new Date(Date.now() - d * day).toISOString();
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
