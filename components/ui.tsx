import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { memo, useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Share, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Colors, Radius } from '@/constants/theme';
import { Fonts } from '@/constants/Typography';
import {
  AD_REASON_TEXT,
  CATEGORIES,
  PRICING_OPTIONS,
  RELEASE_OPTIONS,
  adEstimate,
  formatDate,
  pricingLabel,
  releaseStatus,
  STATUS_LABEL,
} from '@/lib/apps';
import type { PrivacyProgress } from '@/hooks/usePrivacyLabels';
import { useAppStore } from '@/store/useAppStore';
import { retrySaving } from '@/store/useAppStore';
import { useStorageStatus } from '@/store/storage';
import type { AppRecord, ListFilters } from '@/store/types';

export function SearchBar({ value, onChange, placeholder, testID }: { value: string; onChange: (v: string) => void; placeholder: string; testID: string }) {
  return (
    <View style={s.search}>
      <Ionicons name="search" size={20} color={Colors.muted} />
      <TextInput
        testID={testID}
        style={s.searchInput}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={Colors.muted}
        autoCorrect={false}
        returnKeyType="search"
      />
      {value.length > 0 && (
        <Pressable testID={`${testID}-clear`} onPress={() => onChange('')} hitSlop={12} accessibilityLabel="Clear search">
          <Ionicons name="close-circle" size={20} color={Colors.muted} />
        </Pressable>
      )}
    </View>
  );
}

function Pill({ label, active, onPress, chevron, tone, testID }: { label: string; active?: boolean; onPress: () => void; chevron?: boolean; tone?: 'green'; testID: string }) {
  const bg = active ? (tone === 'green' ? Colors.oneTime : Colors.accent) : Colors.surface;
  return (
    <Pressable testID={testID} onPress={onPress} style={[s.pill, { backgroundColor: bg, borderColor: active ? bg : Colors.border }]} accessibilityRole="button" accessibilityState={{ selected: !!active }}>
      <Text style={[s.pillText, active && { color: Colors.bg }]} numberOfLines={1}>{label}</Text>
      {chevron && <Ionicons name="chevron-down" size={16} color={active ? Colors.bg : Colors.text} />}
    </Pressable>
  );
}

const SORTS: { id: ListFilters['sort']; label: string }[] = [
  { id: 'rank', label: 'Rank' },
  { id: 'newest', label: 'Newest to Oldest' },
  { id: 'oldest', label: 'Oldest to Newest' },
];

export function FilterBar({ filters, onChange, showCategory, showAdsFilter, privacyProgress }: { filters: ListFilters; onChange: (f: ListFilters) => void; showCategory: boolean; showAdsFilter?: boolean; privacyProgress?: PrivacyProgress }) {
  const [open, setOpen] = useState(false);
  const cat = CATEGORIES.find((c) => c.id === filters.categoryId) ?? CATEGORIES[0];
  const pricing = PRICING_OPTIONS.find((p) => p.id === filters.pricing) ?? PRICING_OPTIONS[0];
  const set = (patch: Partial<ListFilters>) => onChange({ ...filters, ...patch });
  const nextPricing = () => {
    const i = PRICING_OPTIONS.findIndex((p) => p.id === filters.pricing);
    set({ pricing: PRICING_OPTIONS[(i + 1) % PRICING_OPTIONS.length].id });
  };
  return (
    <View style={s.filters}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.row} contentContainerStyle={s.rowContent}>
        {showCategory && (
          <Pill testID="filter-category" label={cat.label} chevron active={filters.categoryId !== 'all'} onPress={() => setOpen((o) => !o)} />
        )}
        <Pill testID="filter-pricing" label={pricing.label} chevron active={filters.pricing !== 'all'} tone="green" onPress={nextPricing} />
      </ScrollView>
      {showAdsFilter && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.row} contentContainerStyle={s.rowContent}>
          <Pill testID="filter-no-ads" label="Hide apps with ads" active={filters.hideAds} onPress={() => set({ hideAds: !filters.hideAds })} />
        </ScrollView>
      )}
      {showAdsFilter && (
        <Text style={s.adsNote} testID="ads-note">Ads are estimated from the listing text and the App Store privacy label.</Text>
      )}
      {showAdsFilter && privacyProgress?.checking && (
        <Text style={s.adsNote} testID="privacy-checking">Checking privacy labels… {privacyProgress.done} of {privacyProgress.total}</Text>
      )}
      {showAdsFilter && privacyProgress && privacyProgress.failed > 0 && (
        <Text style={s.adsNote} testID="privacy-unavailable">
          {`Labels unavailable for ${privacyProgress.failed} ${privacyProgress.failed === 1 ? 'app' : 'apps'} (kept unless the text says ads)${privacyProgress.failure ? ` · reason: ${privacyProgress.failure}` : ''}`}
        </Text>
      )}
      {open && showCategory && (
        <View style={s.dropdown}>
          {CATEGORIES.map((c) => (
            <Pressable key={c.id} testID={`category-${c.id}`} style={s.dropItem} onPress={() => { set({ categoryId: c.id }); setOpen(false); }}>
              <Text style={[s.dropText, c.id === filters.categoryId && { color: Colors.accent, fontFamily: Fonts.semiBold }]}>{c.label}</Text>
              {c.id === filters.categoryId && <Ionicons name="checkmark" size={18} color={Colors.accent} />}
            </Pressable>
          ))}
        </View>
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.row} contentContainerStyle={s.rowContent}>
        {SORTS.map((o) => (
          <Pill key={o.id} testID={`sort-${o.id}`} label={o.label} active={filters.sort === o.id} onPress={() => set({ sort: o.id })} />
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.row} contentContainerStyle={s.rowContent}>
        <Pill testID="basis-released" label="Sort by Release Date" active={filters.basis === 'released'} onPress={() => set({ basis: 'released' })} />
        <Pill testID="basis-updated" label="Sort by Last Update" active={filters.basis === 'updated'} onPress={() => set({ basis: 'updated' })} />
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.row} contentContainerStyle={s.rowContent}>
        {RELEASE_OPTIONS.map((o) => (
          <Pill key={o.id} testID={`release-${o.id}`} label={o.label} active={filters.release === o.id} onPress={() => set({ release: o.id })} />
        ))}
      </ScrollView>
    </View>
  );
}

function Badge({ text, color, outline }: { text: string; color: string; outline?: boolean }) {
  return (
    <View style={[s.badge, outline ? { borderColor: Colors.border, borderWidth: 1, backgroundColor: Colors.surface } : { backgroundColor: color }]}>
      <Text style={[s.badgeText, outline && { color: Colors.text }]}>{text}</Text>
    </View>
  );
}

export function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

export function Rating({ app, testID }: { app: AppRecord; testID?: string }) {
  const count = app.ratingCount ?? 0;
  const value = app.rating ?? 0;
  if (count <= 0 || value <= 0) {
    return <Text style={s.noRating} testID={testID}>No ratings yet</Text>;
  }
  return (
    <View style={s.ratingRow} testID={testID} accessibilityLabel={`${value.toFixed(1)} out of 5 stars, ${count} ratings`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Ionicons key={i} name={value >= i - 0.25 ? 'star' : value >= i - 0.75 ? 'star-half' : 'star-outline'} size={13} color={Colors.star} />
      ))}
      <Text style={s.ratingText}>{value.toFixed(1)} · {formatCount(count)} ratings</Text>
    </View>
  );
}

export function PriceBadge({ app }: { app: AppRecord }) {
  return app.price > 0 ? <Badge text="One-Time Purchase" color={Colors.oneTime} /> : <Badge text="Free" color="" outline />;
}

export function BookmarkButton({ app, size = 24 }: { app: AppRecord; size?: number }) {
  const saved = useAppStore((st) => st.bookmarks.some((b) => b.id === app.id));
  const toggle = useAppStore((st) => st.toggleBookmark);
  const onPress = useCallback(() => toggle(app), [toggle, app]);
  return (
    <Pressable
      testID={`bookmark-${app.id}`}
      onPress={onPress}
      hitSlop={6}
      style={s.bookmark}
      accessibilityRole="button"
      accessibilityLabel={saved ? 'Remove bookmark' : 'Bookmark app'}
      accessibilityState={{ selected: saved }}
    >
      <Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={size} color={saved ? Colors.accent : Colors.muted} />
    </Pressable>
  );
}

export async function shareApp(app: AppRecord): Promise<void> {
  try {
    await Share.share({ message: `${app.name} — ${app.storeUrl}`, url: app.storeUrl, title: app.name });
  } catch (e) {
    console.error('Share failed', e);
    Alert.alert('Could not share', 'Sharing is not available right now. Please try again.');
  }
}

export function ShareButton({ app, size = 24 }: { app: AppRecord; size?: number }) {
  const onPress = useCallback(() => { void shareApp(app); }, [app]);
  return (
    <Pressable testID={`share-${app.id}`} onPress={onPress} hitSlop={6} style={s.bookmark} accessibilityRole="button" accessibilityLabel={`Share ${app.name}`}>
      <Ionicons name="share-outline" size={size} color={Colors.muted} />
    </Pressable>
  );
}

export function SaveErrorBanner() {
  const failed = useStorageStatus((st) => st.saveFailed);
  if (!failed) return null;
  return (
    <Pressable testID="save-error" onPress={retrySaving} accessibilityRole="button" style={s.saveErr}>
      <Text style={s.saveErrText}>Your changes could not be saved on this phone. Tap to retry.</Text>
    </Pressable>
  );
}

export const AppRow = memo(function AppRow({ app, from }: { app: AppRecord; from: 'search' | 'safari' | 'bookmarks' }) {
  const router = useRouter();
  const status = releaseStatus(app);
  const privacyLabel = useAppStore((st) => st.privacy[app.id]?.label);
  const ads = adEstimate(app, privacyLabel);
  return (
    <View style={s.cardWrap}>
    <Pressable
      testID={`app-row-${app.id}`}
      style={s.card}
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/app/[id]', params: { id: app.id, from } })}
    >
      <Text style={s.rank}>#{app.rank}</Text>
      <Image source={{ uri: app.iconUrl }} style={s.icon} contentFit="cover" />
      <View style={s.info}>
        <Text style={s.name} numberOfLines={2}>{app.name}</Text>
        <Text style={s.sub} numberOfLines={2}>{app.developer}</Text>
        <Rating app={app} testID={`rating-${app.id}`} />
        <Text style={s.sub}>{app.category} · {formatDate(app.releaseDate)}</Text>
        <Text style={s.status}>{STATUS_LABEL[status]} · Updated {formatDate(app.updatedDate)}</Text>
        {app.screenshots.length > 0 && (
          <View style={s.shots}>
            {app.screenshots.slice(0, 3).map((u) => (
              <Image key={u} source={{ uri: u }} style={s.shot} contentFit="cover" />
            ))}
          </View>
        )}
        <View style={s.badges}>
          {app.safari && <Badge text="Safari Add-on" color={Colors.oneTime} />}
          <PriceBadge app={app} />
          {ads.likelyAds && ads.reason && <Badge text={`Likely Ads · ${AD_REASON_TEXT[ads.reason]}`} color="" outline />}
        </View>
      </View>
    </Pressable>
    <View style={s.bookmarkPos}><BookmarkButton app={app} /><ShareButton app={app} /></View>
    </View>
  );
});

export function Notice({ icon, title, body, action, onAction, testID }: { icon: keyof typeof Ionicons.glyphMap; title: string; body: string; action?: string; onAction?: () => void; testID: string }) {
  return (
    <View style={s.notice} testID={testID}>
      <Ionicons name={icon} size={40} color={Colors.muted} />
      <Text style={s.noticeTitle}>{title}</Text>
      <Text style={s.noticeBody}>{body}</Text>
      {action && onAction && (
        <Pressable testID={`${testID}-action`} onPress={onAction} style={s.noticeBtn} accessibilityRole="button">
          <Text style={s.noticeBtnText}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function Spinner() {
  return <ActivityIndicator testID="loading" color={Colors.accent} style={{ marginVertical: 24 }} />;
}

export function timeLabel(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}
export { pricingLabel };

const s = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#1E293B', borderRadius: Radius.md, paddingHorizontal: 12, height: 44 },
  searchInput: { flex: 1, fontFamily: Fonts.regular, fontSize: 16, color: Colors.text, minWidth: 0, height: 44 },
  filters: { gap: 8 },
  row: { flexGrow: 0, flexShrink: 0 },
  rowContent: { gap: 8, paddingRight: 16 },
  adsNote: { fontFamily: Fonts.regular, fontSize: 11, lineHeight: 15, color: Colors.muted },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1 },
  pillText: { fontFamily: Fonts.semiBold, fontSize: 14, color: Colors.text },
  dropdown: { backgroundColor: Colors.surface, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, overflow: 'hidden' },
  dropItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44, paddingHorizontal: 14 },
  dropText: { fontFamily: Fonts.medium, fontSize: 15, color: Colors.text },
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: Colors.surface, borderRadius: 16, borderWidth: 1, borderColor: Colors.border, padding: 12 },
  rank: { fontFamily: Fonts.bold, fontSize: 16, color: Colors.text, width: 30, paddingTop: 16 },
  icon: { width: 56, height: 56, borderRadius: 13, backgroundColor: Colors.border },
  info: { flex: 1, minWidth: 0, gap: 2, paddingRight: 28 },
  name: { fontFamily: Fonts.semiBold, fontSize: 16, color: Colors.text },
  sub: { fontFamily: Fonts.regular, fontSize: 12, color: Colors.muted },
  status: { fontFamily: Fonts.medium, fontSize: 11, color: Colors.accent },
  shots: { flexDirection: 'row', gap: 4, marginTop: 6 },
  shot: { width: 36, height: 64, borderRadius: 5, backgroundColor: Colors.border },
  ratingRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 2 },
  ratingText: { fontFamily: Fonts.regular, fontSize: 12, color: Colors.muted, marginLeft: 4 },
  noRating: { fontFamily: Fonts.regular, fontSize: 12, color: Colors.muted },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6, alignItems: 'center' },
  badge: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 14, alignItems: 'center' },
  badgeText: { fontFamily: Fonts.semiBold, fontSize: 11, color: Colors.bg, textAlign: 'center' },
  cardWrap: { position: 'relative' },
  bookmarkPos: { position: 'absolute', top: 4, right: 4 },
  bookmark: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', },
  saveErr: { backgroundColor: Colors.danger, borderRadius: 12, padding: 12, minHeight: 44, justifyContent: 'center' },
  saveErrText: { fontFamily: Fonts.semiBold, fontSize: 13, color: Colors.bg },
  notice: { alignItems: 'center', gap: 8, padding: 32 },
  noticeTitle: { fontFamily: Fonts.bold, fontSize: 18, color: Colors.text },
  noticeBody: { fontFamily: Fonts.regular, fontSize: 14, color: Colors.muted, textAlign: 'center' },
  noticeBtn: { marginTop: 8, minHeight: 44, paddingHorizontal: 20, borderRadius: 22, backgroundColor: Colors.accent, alignItems: 'center', justifyContent: 'center' },
  noticeBtnText: { fontFamily: Fonts.semiBold, color: Colors.bg, fontSize: 15 },
});
