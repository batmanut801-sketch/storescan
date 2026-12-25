export interface AppRecord {
  id: string;
  name: string;
  developer: string;
  category: string;
  iconUrl: string;
  screenshots: string[];
  releaseDate: string;
  updatedDate: string;
  price: number;
  formattedPrice: string;
  description: string;
  storeUrl: string;
  safari: boolean;
  /** Best-effort guess that a free app shows ads; the App Store API has no ad field. */
  likelyAdSupported?: boolean;
  /** Average user rating 0-5 and number of ratings; absent when unrated. */
  rating?: number;
  ratingCount?: number;
  /** Position in the list it was fetched from (chart or search relevance). */
  rank: number;
}

/** Privacy label result from the app's App Store page; 'unknown' means the lookup failed or had no label. */
export type PrivacyLabel = 'tracks' | 'linked' | 'none' | 'unknown';

/** Why a privacy lookup failed. Shown in the filter note so failures are visible. */
export type PrivacyFailure = 'blocked' | 'redirect' | 'timeout' | 'network' | 'http' | 'no-label';

export interface PrivacyEntry {
  label: PrivacyLabel;
  checkedAt: number;
  /** Failure reason code, saved when label is 'unknown'. */
  failure?: PrivacyFailure;
}

export type SortKey = 'rank' | 'newest' | 'oldest';
export type DateBasis = 'released' | 'updated';
export type ReleaseFilter = 'all' | 'new' | 'new_updated' | 'older_updated';
export type PricingFilter = 'all' | 'one_time' | 'free';
export type ReleaseStatus = 'new' | 'new_updated' | 'older_updated' | 'older';

export interface ListFilters {
  query: string;
  categoryId: string;
  sort: SortKey;
  basis: DateBasis;
  release: ReleaseFilter;
  pricing: PricingFilter;
  hideAds: boolean;
}

export interface CacheEntry {
  key: string;
  updatedAt: number;
  apps: AppRecord[];
}

export interface Preferences {
  [key: string]: unknown;
}
