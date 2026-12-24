import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * The web preview saves in the browser: AsyncStorage keeps web data in localStorage.
 * expo-sqlite on web needs a cross-origin isolated page, which the preview is not.
 */
export const deviceStorage = AsyncStorage;
