import { Redirect, Unmatched, usePathname } from "expo-router";
import { Platform } from "react-native";

/**
 * A link or a notification naming a screen this app doesn't have opens the home screen on a phone, as a tapped
 * notification does. The web keeps Expo Router's own page, which the app's checks report as a broken link, and so does
 * an app with no home screen, where going home would come back here.
 */
export default function NotFound() {
  const pathname = usePathname();
  if (Platform.OS === "web" || pathname === "/") return <Unmatched />;
  return <Redirect href="/" />;
}
