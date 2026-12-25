import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppRow, FilterBar, SaveErrorBanner, Notice, SearchBar, Spinner, timeLabel } from '@/components/ui';
import { Colors } from '@/constants/theme';
import { Fonts } from '@/constants/Typography';
import { DEFAULT_FILTERS, applyFilters } from '@/lib/apps';
import { useAppList, type ListKind } from '@/hooks/useAppList';
import type { ListFilters } from '@/store/types';

export function AppListScreen({ kind }: { kind: ListKind }) {
  const insets = useSafeAreaInsets();
  const [filters, setFilters] = useState<ListFilters>(DEFAULT_FILTERS);
  const { apps: raw, updatedAt, loading, error, retry, searching } = useAppList(kind, filters.query, filters.categoryId);
  const apps = raw;
  const visible = useMemo(() => applyFilters(apps, filters), [apps, filters]);
  const isSafari = kind === 'safari';
  const reset = () => setFilters(DEFAULT_FILTERS);

  const header = (
    <View style={styles.header}>
      <Text style={styles.title}>{isSafari ? 'Safari Add-ons' : 'Search'}</Text>
      <SaveErrorBanner />
      <SearchBar testID="search-input" value={filters.query} onChange={(query) => setFilters((f) => ({ ...f, query }))} placeholder={isSafari ? 'Search Safari add-ons...' : 'Search iOS apps...'} />
      <FilterBar filters={filters} onChange={setFilters} showCategory={!isSafari} showAdsFilter={!isSafari} />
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
