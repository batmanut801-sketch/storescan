import type {
  AppRecord,
  ListFilters,
  PricingFilter,
  PrivacyEntry,
  PrivacyLabel,
  ReleaseFilter,
  ReleaseStatus,
} from '@/store/types';

/** Larger rendition of an Apple CDN image, keeping its aspect ratio and file type. */
export function upscaleArtwork(url: string, maxSide = 1290): string {
  const m = url.match(/\/(\d+)x(\d+)(bb|sr)?\.(jpg|png)(\?.*)?$/i);
  if (!m) return url;
  const w = Number(m[1]);
  const h = Number(m[2]);
  const big = Math.max(w, h);
  if (!w || !h || big >= maxSide) return url;
  const k = maxSide / big;
  return url.replace(m[0], `/${Math.round(w * k)}x${Math.round(h * k)}${m[3] ?? 'bb'}.${m[4]}`);
}

export const NEW_WINDOW_DAYS = 180;
const DAY = 86_400_000;

export interface Category {
  id: string;
  label: string;
  genreId: string | null;
}

export const CATEGORIES: Category[] = [
  { id: 'all', label: 'All Categories', genreId: null },
  { id: 'utilities', label: 'Utilities', genreId: '6002' },
  { id: 'productivity', label: 'Productivity', genreId: '6007' },
  { id: 'photo', label: 'Photo & Video', genreId: '6008' },
  { id: 'finance', label: 'Finance', genreId: '6015' },
  { id: 'health', label: 'Health & Fitness', genreId: '6013' },
  { id: 'dev', label: 'Developer Tools', genreId: '6026' },
  { id: 'education', label: 'Education', genreId: '6017' },
  { id: 'entertainment', label: 'Entertainment', genreId: '6016' },
];

export const PRICING_OPTIONS: { id: PricingFilter; label: string }[] = [
  { id: 'all', label: 'All Pricing' },
  { id: 'one_time', label: 'One-Time Purchase' },
  { id: 'free', label: 'Free' },
];

export const RELEASE_OPTIONS: { id: ReleaseFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'new', label: 'New Releases' },
  { id: 'new_updated', label: 'Recently Updated New Releases' },
  { id: 'older_updated', label: 'Older Updated' },
];

export const DEFAULT_FILTERS: ListFilters = {
  query: '',
  categoryId: 'all',
  sort: 'rank',
  basis: 'released',
  release: 'all',
  pricing: 'all',
  hideAds: false,
};

const SAFARI_RE = /safari[^.\n]{0,40}(extension|content blocker|add-?on|web extension)|(extension|content blocker|add-?on)s?[^.\n]{0,30}safari/i;

export function detectSafari(description: string): boolean {
  return SAFARI_RE.test(description);
}

// The iTunes Search API has no ad field. These patterns estimate ads from the listing text.
// Paid apps are not flagged: a one-time purchase rarely comes with ads.
const ADS_UPSELL_RE =
  /\b(?:remove|removes|removing|get rid of)\s+(?:all\s+)?(?:the\s+)?(?:ads?|advertisements?)\b|\b(?:upgrade|subscribe|go|get|unlock|switch)\b[^.!?\n]{0,30}\bad[-\s]?free\b|\bad[-\s]?free\s+(?:version|upgrade|option|plan|tier|subscription)\b|\b(?:disable|turn off|hide|skip|block)\s+(?:all\s+)?(?:the\s+)?(?:ads?|advertisements?)\b|\bad\s*removal\b|\b(?:ads?|advertisements?)\s+remov(?:al|er)\b/i;
const ADS_NEGATED_RE =
  /\b(?:no|zero|without|free of|free from)\s+(?:(?:third[- ]party|banner|pop[- ]?up|intrusive|annoying|in[- ]app|video|rewarded)\s+){0,2}(?:ads?|advertisements?|advertising)\b|\b(?:never|not)\s+(?:show|shows|display|displays|include|includes|have|has|contain|contains|serve|serves|use|uses)\s+(?:any\s+)?(?:(?:third[- ]party|banner)\s+)?(?:ads?|advertisements?|advertising)\b|\b(?:ad|ads)[-\s]?free\b/gi;
const ADS_SHOWN_RE =
  /\bad[-\s]?supported\b|\bsupported by advertis(?:ing|ers?)\b|\bsupported by ads?\b|\bfunded by ads?\b|\bfree with ads?\b|\b(?:contains?|includes?|has|have|shows?|displays?|serves?|features?)\s+(?:some\s+|third[- ]party\s+|banner\s+|interstitial\s+|pop[- ]?up\s+|video\s+|rewarded\s+)?(?:ads?|advertisements?|advertising)\b|\bwith ads\b|\b(?:ads?|advertisements?|advertising)\s+(?:are|is|may be|will be|can be)\s+(?:shown|displayed|included|served|present|used)\b|\b(?:in[- ]app|third[- ]party)\s+(?:ads?|advertisements?|advertising)\b|\b(?:banner|interstitial|rewarded|video|pop[- ]?up)\s+(?:ads?|advertisements?)\b|\bwatch\s+(?:(?:a|an|the|short|a short)\s+)?(?:ad|advertisement|ads|advertisements)\b|\bwatch\s+(?:(?:a|an|the|short|a short)\s+)?video\s+to\s+(?:earn|unlock|continue|get|receive|claim|play)\b|\brewarded\s+(?:ads?|videos?|advertisements?)\b|\b(?:ads?|advertising)\s+(?:help|helps|keep|keeps|support|supports|fund|funds|allow|allows)\b[^.!?\n]{0,40}\bfree\b/i;

/** Best-effort guess that a free app shows ads, using the listing text only. */
export function detectLikelyAds(description: string, price: number): boolean {
  if (price > 0) return false;
  const text = description.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ');
  if (ADS_UPSELL_RE.test(text)) return true;
  return ADS_SHOWN_RE.test(text.replace(ADS_NEGATED_RE, ' '));
}

export type AdReason = 'tracks' | 'linked' | 'text';
export type AdSource = 'privacy' | 'text' | 'unknown';

export interface AdEstimate {
  likelyAds: boolean;
  reason?: AdReason;
  /** 'unknown' means the privacy lookup failed, so the listing-text guess was used. */
  source: AdSource;
}

export const AD_REASON_TEXT: Record<AdReason, string> = {
  tracks: 'tracks you',
  linked: 'linked data',
  text: 'text says ads',
};

/**
 * Combined ad guess. A loaded privacy label decides first: tracking or linked data flags the app,
 * and neither section clears it. When the label is missing or the lookup failed, listing text decides.
 */
export function adEstimate(app: AppRecord, privacy?: PrivacyLabel): AdEstimate {
  if (privacy === 'tracks') return { likelyAds: true, reason: 'tracks', source: 'privacy' };
  if (privacy === 'linked') return { likelyAds: true, reason: 'linked', source: 'privacy' };
  if (privacy === 'none') return { likelyAds: false, source: 'privacy' };
  const textAds = app.likelyAdSupported ?? detectLikelyAds(app.description, app.price);
  const source: AdSource = privacy === 'unknown' ? 'unknown' : 'text';
  return textAds ? { likelyAds: true, reason: 'text', source } : { likelyAds: false, source };
}

/** The saved flag, or an estimate from the listing when an older saved list has no flag. */
export function hasLikelyAds(app: AppRecord, privacy?: PrivacyLabel): boolean {
  return adEstimate(app, privacy).likelyAds;
}

interface RawApp {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  primaryGenreName?: string;
  artworkUrl512?: string;
  artworkUrl100?: string;
  screenshotUrls?: string[];
  releaseDate?: string;
  currentVersionReleaseDate?: string;
  price?: number;
  formattedPrice?: string;
  description?: string;
  trackViewUrl?: string;
  averageUserRating?: number;
  userRatingCount?: number;
}

/** Turns one App Store lookup/search result into a record; null when it lacks the essentials. */
export function parseApp(raw: RawApp, rank: number): AppRecord | null {
  if (!raw.trackId || !raw.trackName || !raw.releaseDate) return null;
  const rawDescription = raw.description ?? '';
  const description = rawDescription.slice(0, 1500);
  const price = typeof raw.price === 'number' ? raw.price : 0;
  return {
    id: String(raw.trackId),
    name: raw.trackName,
    developer: raw.artistName ?? '',
    category: raw.primaryGenreName ?? '',
    iconUrl: raw.artworkUrl512 ?? raw.artworkUrl100 ?? '',
    screenshots: (raw.screenshotUrls ?? []).slice(0, 5),
    releaseDate: raw.releaseDate,
    updatedDate: raw.currentVersionReleaseDate ?? raw.releaseDate,
    price,
    formattedPrice: raw.formattedPrice ?? (price > 0 ? `$${price.toFixed(2)}` : 'Free'),
    description,
    storeUrl: raw.trackViewUrl ?? `https://apps.apple.com/app/id${raw.trackId}`,
    safari: detectSafari(rawDescription),
    likelyAdSupported: detectLikelyAds(rawDescription, price),
    rating: typeof raw.averageUserRating === 'number' ? raw.averageUserRating : undefined,
    ratingCount: typeof raw.userRatingCount === 'number' ? raw.userRatingCount : 0,
    rank,
  };
}

export function releaseStatus(app: AppRecord, now: number = Date.now()): ReleaseStatus {
  const released = Date.parse(app.releaseDate);
  const parsedUpdate = Date.parse(app.updatedDate);
  const updated = Number.isNaN(parsedUpdate) ? released : parsedUpdate;
  const isNew = now - released <= NEW_WINDOW_DAYS * DAY;
  if (isNew) return updated - released > DAY ? 'new_updated' : 'new';
  return now - updated <= NEW_WINDOW_DAYS * DAY ? 'older_updated' : 'older';
}

/** New Releases covers every recent release, whether or not it has been updated since. */
export function matchesRelease(app: AppRecord, filter: ReleaseFilter, now: number = Date.now()): boolean {
  const status = releaseStatus(app, now);
  if (filter === 'all') return true;
  if (filter === 'new') return status === 'new' || status === 'new_updated';
  return status === filter;
}

export const STATUS_LABEL: Record<ReleaseStatus, string> = {
  new: 'New Release',
  new_updated: 'New Release · Updated',
  older_updated: 'Older · Recently Updated',
  older: 'Older App',
};

export function pricingOf(app: AppRecord): 'one_time' | 'free' {
  return app.price > 0 ? 'one_time' : 'free';
}

export function pricingLabel(app: AppRecord): string {
  return app.price > 0 ? 'One-Time Purchase' : 'Free';
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function applyFilters(
  apps: AppRecord[],
  f: ListFilters,
  now: number = Date.now(),
  privacy: Record<string, PrivacyEntry> = {},
): AppRecord[] {
  const category = CATEGORIES.find((c) => c.id === f.categoryId);
  const tokens = f.query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const out = apps.filter((a) => {
    if (category?.genreId && a.category !== category.label) return false;
    if (f.pricing !== 'all' && pricingOf(a) !== f.pricing) return false;
    if (f.hideAds && hasLikelyAds(a, privacy[a.id]?.label)) return false;
    if (f.release !== 'all' && !matchesRelease(a, f.release, now)) return false;
    if (tokens.length > 0) {
      const hay = `${a.name} ${a.description} ${a.category} ${a.developer}`.toLowerCase();
      if (!tokens.every((t) => hay.includes(t))) return false;
    }
    return true;
  });
  if (f.sort === 'rank') return out.sort((a, b) => a.rank - b.rank);
  const field = f.basis === 'released' ? 'releaseDate' : 'updatedDate';
  const dir = f.sort === 'newest' ? -1 : 1;
  const time = (a: AppRecord) => {
    const t = Date.parse(a[field]);
    return Number.isNaN(t) ? null : t;
  };
  return out.sort((a, b) => {
    const ta = time(a);
    const tb = time(b);
    if (ta === null || tb === null) return ta === tb ? a.rank - b.rank : ta === null ? 1 : -1;
    return dir * (ta - tb) || a.rank - b.rank;
  });
}

export function dedupe(apps: AppRecord[]): AppRecord[] {
  const seen = new Set<string>();
  const out: AppRecord[] = [];
  for (const a of apps) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    out.push({ ...a, rank: out.length + 1 });
  }
  return out;
}
