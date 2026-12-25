import { useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View, type ViewToken } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppRow, FilterBar, SaveErrorBanner, Notice, SearchBar, Spinner, timeLabel } from '@/components/ui';
import { Colors } from '@/constants/theme';
import { Fonts } from '@/constants/Typography';
import { DEFAULT_FILTERS, applyFilters, hasLikelyAds } from '@/lib/apps';
import { useAppList, type ListKind } from '@/hooks/useAppList';
import { usePrivacyLabels } from '@/hooks/usePrivacyLabels';
import { useAppStore } from '@/store/useAppStore';
import type { AppRecord, ListFilters } from '@/store/types';

export function AppListScreen({ kind }: { kind: ListKind }) {
  const insets = useSafeAreaInsets();
  const [filters, setFilters] = useState<ListFilters>(DEFAULT_FILTERS);
  const privacy = useAppStore((s) => s.privacy);
  const { apps: raw, updatedAt, loading, error, retry, searching } = useAppList(kind, filters.query, filters.categoryId);
  const apps = raw;
  const visible = useMemo(() => applyFilters(apps, filters, Date.now(), privacy), [apps, filters, privacy]);
  const isSafari = kind === 'safari';
  const reset = () => setFilters(DEFAULT_FILTERS);
  const adsFilterOn = !isSafari && filters.hideAds;

  const [visibleKey, setVisibleKey] = useState('');
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken<AppRecord>[] }) => {
    setVisibleKey(viewableItems.map((v) => v.item.id).join(','));
  }).current;
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 10 }).current;
  const visibleIds = useMemo(() => (visibleKey ? visibleKey.split(',') : []), [visibleKey]);
  // Text-flagged apps are hidden as soon as the chip is on. Check their labels too, because a clean label clears the flag.
  const hiddenTextIds = useMemo(
    () => (adsFilterOn ? apps.filter((a) => privacy[a.id] === undefined && hasLikelyAds(a)).map((a) => a.id) : []),
    [adsFilterOn, apps, privacy],
  );
  const lookupIds = useMemo(() => [...new Set([...visibleIds, ...hiddenTextIds])], [visibleIds, hiddenTextIds]);
  const checkingPrivacy = usePrivacyLabels(lookupIds, adsFilterOn);

  const header = (
    <View style={styles.header}>
      <Text style={styles.title}>{isSafari ? 'Safari Add-ons' : 'Search'}</Text>
      <SaveErrorBanner />
      <SearchBar testID="search-input" value={filters.query} onChange={(query) => setFilters((f) => ({ ...f, query }))} placeholder={isSafari ? 'Search Safari add-ons...' : 'Search iOS apps...'} />
      <FilterBar filters={filters} onChange={setFilters} showCategory={!isSafari} showAdsFilter={!isSafari} checkingPrivacy={checkingPrivacy} />
      {updatedAt !== null && (
        <Text style={styles.updated} testID="last-updated">
          {error ? `Showing saved results · last updated ${timeLabel(updatedAt)}` : `Last updated ${timeLabel(updatedAt)}`}
        </Text>
      )}
      {error && updatedAt !== null && <Text style={styles.err} testID="load-error" onPress={retry}>{error} Tap to retry.</Text>}
    </View>
  );

  let empty: React.ReactNode = null;
  if (loading || searching) empty = apps.length === 0 ? <Spinner /> : null;
  else if (error && apps.length === 0) empty = <Notice testID="error-state" icon="cloud-offline-outline" title="Couldn't load apps" body={error} action="Retry" onAction={retry} />;
  else if (apps.length > 0 && visible.length === 0) empty = <Notice testID="no-match" icon="search-outline" title="No apps matched" body="No apps match this search and filter combination." action="Clear filters" onAction={reset} />;
  else if (apps.length === 0) empty = <Notice testID="empty-state" icon="apps-outline" title={isSafari ? 'No Safari add-ons found' : 'No apps found'} body="Try a different search." action="Clear filters" onAction={reset} />;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <FlatList
        data={visible}
        keyExtractor={(a) => a.id}
        renderItem={({ item }) => <AppRow app={item} from={kind} />}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={loading && apps.length > 0 ? <Spinner /> : null}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={Sep}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        keyboardShouldPersistTaps="handled"
        testID="app-list"
      />
    </View>
  );
}

const Sep = () => <View style={{ height: 10 }} />;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg },
  content: { paddingHorizontal: 16, paddingBottom: 24 },
  header: { gap: 10, paddingTop: 8, paddingBottom: 12 },
  title: { fontFamily: Fonts.bold, fontSize: 34, color: Colors.text },
  updated: { fontFamily: Fonts.regular, fontSize: 12, color: Colors.muted },
  err: { fontFamily: Fonts.medium, fontSize: 12, color: Colors.danger },
});
