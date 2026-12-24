import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppRow, Notice, SaveErrorBanner } from '@/components/ui';
import { Colors } from '@/constants/theme';
import { Fonts } from '@/constants/Typography';
import { useAppStore } from '@/store/useAppStore';

export default function BookmarksScreen() {
  const insets = useSafeAreaInsets();
  const bookmarks = useAppStore((s) => s.bookmarks);
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <FlatList
        data={bookmarks}
        keyExtractor={(a) => a.id}
        renderItem={({ item }) => <AppRow app={item} from="bookmarks" />}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.title}>Bookmarks</Text>
            <SaveErrorBanner />
          </View>
        }
        ListEmptyComponent={<Notice testID="bookmarks-empty" icon="bookmark-outline" title="No bookmarks yet" body="Tap the bookmark on any app to save it here." />}
        ItemSeparatorComponent={Sep}
        contentContainerStyle={styles.content}
        testID="bookmark-list"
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
});
