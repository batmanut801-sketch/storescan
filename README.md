# Storescan

Storescan is an iPhone app built with Expo (React Native, TypeScript, expo-router). It scans the App Store with the iTunes Search API and helps you find and filter apps.

## Tabs

- **Search** — Search iOS apps, filter and sort the results, and open app details.
- **Safari Add-ons** — Apps whose description mentions Safari extensions, content blockers or add-ons.
- **Bookmarks** — Apps you saved for later.

App rows show rank, icon, name, developer, rating, category, release date, status, screenshots, and badges for Safari Add-on, price and likely ads (with the reason). The detail screen shows pricing, release date, last updated, Safari compatibility, description and screenshots (tap a screenshot to view it full screen), plus Share, Bookmark and Open in App Store.

## Filters

- **Price** — All Pricing, Free, or One-Time Purchase.
- **Hide apps with ads** — Hides apps that are likely ad-supported. The guess uses the App Store privacy label and the listing text:
  - **Privacy label** — "Data Used to Track You" flags the app as "tracks you". "Data Linked to You" flags it as "linked data". A label with neither section, including "Data Not Collected" or only "Data Not Linked to You", does not flag it. This signal applies to free and paid apps.
  - **Listing text** — Free apps are flagged as "text says ads" when the description mentions ads, for example "ad-supported", "free with ads" or "remove ads". Paid apps are never flagged by text alone.
  - The app reads the privacy label from the app's App Store page. While the chip is on, it checks the apps in the current result list directly, two at a time, and saves each label as it arrives, so matching apps disappear while the list loads. Results are cached per app. A small line shows progress ("Checking privacy labels… 12 of 40"). If some lookups fail, the line shows how many and the reason code, for example "Labels unavailable for 3 apps (kept unless the text says ads) · reason: blocked"; those apps keep the listing-text guess and the privacy source is marked unknown. The lookup tries a plain request first, then a desktop browser User-Agent, then the English page URL. A redirect to the App Store app counts as a failure, and a 403 or 429 pauses all lookups for 2 minutes. Privacy labels are written by the app's developer, not checked by Apple.
- **Category** — All Categories, Utilities, Productivity, Photo & Video, Finance, Health & Fitness, Developer Tools, Education, Entertainment.
- **Release status** — All, New Releases, Recently Updated New Releases, Older Updated.
- **Sort** — Rank, Newest to Oldest, or Oldest to Newest, using either the release date or the last update date.
- **Text search** — Matches the app title, description, category and developer.

Ratings are shown on app cards and on the app detail screen.

## Run locally

1. Install dependencies:

   ```bash
   bun install
   ```

2. Start the app:

   ```bash
   npx expo start
   ```

3. Run the tests:

   ```bash
   bun run test
   ```

## Support

I'm here helping the community and would appreciate your help. Venmo me at https://venmo.com/u/Frank-Contreras-80

## License

MIT
