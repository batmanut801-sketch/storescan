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
  /** Average user rating 0-5 and number of ratings; absent when unrated. */
  rating?: number;
  ratingCount?: number;
  /** Position in the list it was fetched from (chart or search relevance). */
  rank: number;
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
}

export interface CacheEntry {
  key: string;
  updatedAt: number;
  apps: AppRecord[];
}

export interface Preferences {
  [key: string]: unknown;
}
