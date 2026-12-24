import { Ionicons } from '@expo/vector-icons';
import { Image, type ImageStyle } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type StyleProp } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BookmarkButton, ShareButton, Notice, Rating, SaveErrorBanner, Spinner } from '@/components/ui';
import { Colors } from '@/constants/theme';
import { Fonts } from '@/constants/Typography';
import { formatDate, STATUS_LABEL, releaseStatus, upscaleArtwork } from '@/lib/apps';
import { lookupApps } from '@/lib/itunes';
import { useAppStore } from '@/store/useAppStore';
import type { AppRecord } from '@/store/types';

function ShotImage({ uri, style, contentFit }: { uri: string; style: StyleProp<ImageStyle>; contentFit: 'cover' | 'contain' }) {
  const [useOriginal, setUseOriginal] = useState(false);
  const src = useOriginal ? uri : upscaleArtwork(uri);
  return <Image source={{ uri: src }} style={style} contentFit={contentFit} onError={() => setUseOriginal(true)} />;
}

export default function AppDetail() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const cache = useAppStore((s) => s.cache);
  const bookmarks = useAppStore((s) => s.bookmarks);
  const [fetched, setFetched] = useState<AppRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const { width: winW, height: winH } = useWindowDimensions();
  const closeViewer = useCallback(() => setViewerIndex(null), []);

  const cached = Object.values(cache).flatMap((e) => e.apps).find((a) => a.id === id) ?? bookmarks.find((a) => a.id === id);
  const cachedRank = cached?.rank ?? 0;
  const hasCached = cached !== undefined;
  const base = fetched ?? cached ?? null;
  const app = base;

  useEffect(() => {
    let cancelled = false;
    void tick;
    const run = async () => {
      try {
        const [fresh] = await lookupApps([String(id)]);
        if (cancelled) return;
        if (fresh) setFetched({ ...fresh, rank: cachedRank });
        else if (!hasCached) setError('This app is no longer available.');
      } catch (e) {
        console.error('Detail lookup failed', e);
        if (!cancelled && !hasCached) setError(e instanceof Error ? e.message : 'Could not load this app.');
      }
    };
    void run();
    return () => { cancelled = true; };
  }, [id, tick, cachedRank, hasCached]);

  const goBack = useCallback(() => router.navigate(from === 'safari' ? '/safari' : from === 'bookmarks' ? '/bookmarks' : '/'), [router, from]);
  const open = useCallback(async () => {
    if (!app) return;
    try {
      setLinkError(null);
      await Linking.openURL(app.storeUrl);
    } catch (e) {
      console.error('Could not open App Store link', e);
      setLinkError('Could not open the App Store link.');
    }
  }, [app]);

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.topRow}>
      <Pressable testID="back" onPress={goBack} style={styles.back} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back">
        <Ionicons name="chevron-back" size={26} color={Colors.accent} />
        <Text style={styles.backText}>{from === 'safari' ? 'Safari Add-ons' : from === 'bookmarks' ? 'Bookmarks' : 'Search'}</Text>
      </Pressable>
      {app && <View style={styles.actions}><ShareButton app={app} size={28} /><BookmarkButton app={app} size={28} /></View>}
      </View>
      {!app && !error && <Spinner />}
      {!app && error && <Notice testID="detail-error" icon="cloud-offline-outline" title="Couldn't load app" body={error} action="Retry" onAction={() => { setError(null); setTick((t) => t + 1); }} />}
      {app && (
        <ScrollView contentContainerStyle={styles.content}>
          <SaveErrorBanner />
          <View style={styles.head}>
            <Image source={{ uri: app.iconUrl }} style={styles.icon} />
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <Text style={styles.name} testID="detail-name">{app.name}</Text>
              <Text style={styles.muted}>{app.developer}</Text>
              <Rating app={app} testID="detail-rating" />
              <Text style={styles.muted}>{app.category}{app.rank > 0 ? ` · #${app.rank} in ${app.category}` : ''}</Text>
            </View>
          </View>
          <View style={styles.grid}>
            <Cell label="Pricing" value={app.price > 0 ? `One-Time Purchase — ${app.formattedPrice}` : 'Free'} testID="detail-pricing" />
            <Cell label="Release Date" value={formatDate(app.releaseDate)} testID="detail-release" />
            <Cell label="Last Updated" value={formatDate(app.updatedDate)} testID="detail-updated" />
            <Cell label="Safari Add-on" value={app.safari ? 'Compatible' : 'Not Listed'} testID="detail-safari" />
          </View>
          <Text style={styles.status}>{STATUS_LABEL[releaseStatus(app)]}</Text>
          <View style={styles.about}>
            <Text style={styles.h2}>About This App</Text>
            <Text style={styles.body} numberOfLines={12}>{app.description || 'No description available.'}</Text>
          </View>
          {app.screenshots.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={{ gap: 10 }}>
              {app.screenshots.map((u, i) => (
                <Pressable key={u} testID={`screenshot-${i}`} accessibilityRole="button" accessibilityLabel={`Open screenshot ${i + 1} full screen`} onPress={() => { setPage(i); setViewerIndex(i); }}>
                  <ShotImage uri={u} style={styles.shot} contentFit="cover" />
                </Pressable>
              ))}
            </ScrollView>
          )}
          <Modal visible={viewerIndex !== null} transparent animationType="fade" onRequestClose={closeViewer} statusBarTranslucent>
            <View style={styles.viewer} testID="screenshot-viewer">
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                contentOffset={{ x: (viewerIndex ?? 0) * winW, y: 0 }}
                onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / winW))}
              >
                {app.screenshots.map((u, i) => (
                  <Pressable key={u} onPress={closeViewer} style={{ width: winW, height: winH, justifyContent: 'center' }} accessibilityLabel={`Screenshot ${i + 1}`}>
                    <ShotImage uri={u} style={{ width: winW, height: winH * 0.8 }} contentFit="contain" />
                  </Pressable>
                ))}
              </ScrollView>
              <Pressable testID="screenshot-close" onPress={closeViewer} style={[styles.viewerClose, { top: insets.top + 12 }]} accessibilityRole="button" accessibilityLabel="Close full-screen preview">
                <Ionicons name="close" size={26} color="#fff" />
              </Pressable>
              <Text style={[styles.viewerCount, { bottom: insets.bottom + 20 }]}>{page + 1} / {app.screenshots.length}</Text>
            </View>
          </Modal>
          {linkError && <Text style={styles.err}>{linkError}</Text>}
          <Pressable testID="open-store" onPress={open} style={styles.cta} accessibilityRole="button">
            <Text style={styles.ctaText}>Open in App Store</Text>
          </Pressable>
        </ScrollView>
      )}
    </View>
  );
}

function Cell({ label, value, testID }: { label: string; value: string; testID: string }) {
  return (
    <View style={styles.cell}>
      <Text style={styles.cellLabel}>{label}</Text>
      <Text style={styles.cellValue} testID={testID}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.bg },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: 12 },
  actions: { flexDirection: 'row', alignItems: 'center' },
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 12 },
  backText: { fontFamily: Fonts.medium, fontSize: 17, color: Colors.accent },
  content: { padding: 16, gap: 14 },
  head: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  icon: { width: 96, height: 96, borderRadius: 22, backgroundColor: Colors.border },
  name: { fontFamily: Fonts.bold, fontSize: 24, color: Colors.text },
  muted: { fontFamily: Fonts.medium, fontSize: 14, color: Colors.muted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: Colors.surface, borderRadius: 16, borderWidth: 1, borderColor: Colors.border, overflow: 'hidden' },
  cell: { width: '50%', padding: 14, gap: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: Colors.border },
  cellLabel: { fontFamily: Fonts.medium, fontSize: 12, color: Colors.muted },
  cellValue: { fontFamily: Fonts.semiBold, fontSize: 15, color: Colors.text },
  status: { fontFamily: Fonts.semiBold, fontSize: 13, color: Colors.accent },
  about: { backgroundColor: Colors.surface, borderRadius: 16, borderWidth: 1, borderColor: Colors.border, padding: 16, gap: 6 },
  h2: { fontFamily: Fonts.bold, fontSize: 18, color: Colors.text },
  body: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 20, color: Colors.muted },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)' },
  viewerClose: { position: 'absolute', right: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  viewerCount: { position: 'absolute', alignSelf: 'center', color: '#fff', fontSize: 14 },
  shot: { width: 130, height: 230, borderRadius: 14, backgroundColor: Colors.border },
  err: { fontFamily: Fonts.medium, color: Colors.danger, fontSize: 13 },
  cta: { minHeight: 52, borderRadius: 26, backgroundColor: Colors.accent, alignItems: 'center', justifyContent: 'center' },
  ctaText: { fontFamily: Fonts.bold, fontSize: 17, color: Colors.bg },
});
