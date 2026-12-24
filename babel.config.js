module.exports = function (api) {
  const platform = api.caller((c) => c?.platform);
  const isDev = api.caller((c) => c?.isDev);
  const sourceMeta = process.env.EXPO_SOURCE_METADATA;
  api.cache.using(() => `${platform}:${isDev}:${sourceMeta}`);

  const plugins = [];

  // Source metadata for AI agent inspection (web preview + local dev only)
  // isDev is true during Metro dev server; EXPO_SOURCE_METADATA is set by
  // build_manager.py so that `expo export` (always production) still injects metadata.
  if (platform === 'web' && (isDev || process.env.EXPO_SOURCE_METADATA === '1')) {
    plugins.push('./babel-plugin-source-metadata');
  }

  return {
    presets: [
      [
        'babel-preset-expo',
        {
          unstable_transformImportMeta: true,
        },
      ],
    ],
    plugins,
    overrides: [
      {
        // Include @fastshot/* packages for env var inlining
        // babel-preset-expo skips node_modules, so we need this override.
        // A function, not a RegExp: SDK 57's @expo/metro-config loads this
        // config without a filename to build its transform cache key, and
        // Babel rejects string/RegExp patterns in that case.
        // The trailing slash keeps a package such as @fastshot/adsx out.
        include: (filename) =>
          typeof filename === 'string' && /node_modules\/@fastshot\/(ai|auth|ads)\//.test(filename),
        plugins: [
          [
            'transform-inline-environment-variables',
            {
              include: [
                'EXPO_PUBLIC_PROJECT_ID',
                'EXPO_PUBLIC_NEWELL_API_URL',
                'EXPO_PUBLIC_NEWELL_APP_KEY',
                'EXPO_PUBLIC_AUTH_BROKER_URL',
                // @fastshot/ads: AdMob IDs and settings saved in Monetization → AdMob.
                'EXPO_PUBLIC_ADMOB_ANDROID_APP_ID',
                'EXPO_PUBLIC_ADMOB_IOS_APP_ID',
                'EXPO_PUBLIC_ADMOB_ANDROID_BANNER_ID',
                'EXPO_PUBLIC_ADMOB_ANDROID_INTERSTITIAL_ID',
                'EXPO_PUBLIC_ADMOB_ANDROID_REWARDED_ID',
                'EXPO_PUBLIC_ADMOB_ANDROID_APP_OPEN_ID',
                'EXPO_PUBLIC_ADMOB_ANDROID_REWARDED_INTERSTITIAL_ID',
                'EXPO_PUBLIC_ADMOB_ANDROID_NATIVE_ID',
                'EXPO_PUBLIC_ADMOB_IOS_BANNER_ID',
                'EXPO_PUBLIC_ADMOB_IOS_INTERSTITIAL_ID',
                'EXPO_PUBLIC_ADMOB_IOS_REWARDED_ID',
                'EXPO_PUBLIC_ADMOB_IOS_APP_OPEN_ID',
                'EXPO_PUBLIC_ADMOB_IOS_REWARDED_INTERSTITIAL_ID',
                'EXPO_PUBLIC_ADMOB_IOS_NATIVE_ID',
                'EXPO_PUBLIC_ADMOB_MODE',
                'EXPO_PUBLIC_ADMOB_CHILD_DIRECTED',
                'EXPO_PUBLIC_ADMOB_MAX_CONTENT_RATING',
                'EXPO_PUBLIC_ADMOB_INTERSTITIAL_MIN_INTERVAL_SEC',
              ],
            },
          ],
        ],
      },
    ],
  };
};
