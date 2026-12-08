import { withAndroidManifest, withAppBuildGradle, withDangerousMod, type ConfigPlugin } from 'expo/config-plugins';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExpoConfig } from 'expo/config';
import { version } from './package.json';

const MAX_RC = 98;
/** The last digits of a final release, above any of its candidates. */
const FINAL = 99;

/**
 * Android versionCode from MAJOR.MINOR.PATCH or MAJOR.MINOR.PATCH-rc.N (ADR 0007):
 * MAJOR*1_000_000 + MINOR*10_000 + PATCH*100 + N, with 99 for the final release,
 * so each release candidate installs over the one before and the final over its
 * candidates. MINOR and PATCH go up to 99, N from 1 to 98.
 * The app has a copy in `src/core/version.ts` (Expo's config loader can't import
 * local TypeScript); `__tests__/app.config.test.ts` keeps both in agreement.
 */
export function versionCode(semver: string): number {
  const match = /^(\d+)\.(\d{1,2})\.(\d{1,2})(?:-rc\.([1-9]\d?))?$/.exec(semver);
  const candidate = match?.[4] === undefined ? null : Number(match[4]);
  if (!match || (candidate !== null && candidate > MAX_RC)) {
    throw new Error(`Version "${semver}" must be MAJOR.MINOR.PATCH or MAJOR.MINOR.PATCH-rc.N, with MINOR and PATCH up to 99 and N up to ${MAX_RC}`);
  }
  const [major, minor, patch] = match.slice(1, 4).map(Number);
  return major * 1_000_000 + minor * 10_000 + patch * 100 + (candidate ?? FINAL);
}

/**
 * Signs release builds with the Edji key when `EDJI_KEYSTORE_FILE` is set
 * (the release workflow sets it from GitHub secrets), else with the template's
 * debug key, as before. In-app updates (ADR 0007) rely on every release having
 * the same private key: Android only installs an update signed like the app.
 * Fails the prebuild if the template changed and the patch no longer applies.
 */
export const withReleaseSigning: ConfigPlugin = (config) =>
  withAppBuildGradle(config, (c) => {
    c.modResults.contents = patchReleaseSigning(c.modResults.contents);
    return c;
  });

const RELEASE_SIGNING = `signingConfigs {
        release {
            if (System.getenv('EDJI_KEYSTORE_FILE')) {
                storeFile file(System.getenv('EDJI_KEYSTORE_FILE'))
                storePassword System.getenv('EDJI_KEYSTORE_PASSWORD')
                keyAlias System.getenv('EDJI_KEY_ALIAS')
                keyPassword System.getenv('EDJI_KEYSTORE_PASSWORD')
            }
        }`;

/** The template's app/build.gradle with the Edji release signing. Idempotent. */
export function patchReleaseSigning(gradle: string): string {
  if (gradle.includes('EDJI_KEYSTORE_FILE')) return gradle;
  const releaseUsesDebug = /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/;
  if (!gradle.includes('signingConfigs {') || !releaseUsesDebug.test(gradle)) {
    throw new Error('withReleaseSigning: app/build.gradle no longer matches the Expo template; update the patch');
  }
  return gradle
    .replace('signingConfigs {', RELEASE_SIGNING)
    .replace(releaseUsesDebug, "$1signingConfig System.getenv('EDJI_KEYSTORE_FILE') ? signingConfigs.release : signingConfigs.debug");
}

/** The Christmas theme's ribbon, same as `christmas.ribbon` in `src/theme/palette.ts`; a test keeps them equal. */
export const CHRISTMAS_RIBBON = '#C8102E';

const LAUNCHER_FILTER = { action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }], category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }] };

/**
 * One launcher icon per theme (ADR 0033): MainActivity stops being the launcher and two
 * activity-aliases take its place, the default enabled and the Christmas one disabled.
 * `LauncherIcon.kt` swaps them at runtime. Fails the prebuild if the template has no MainActivity.
 */
export function addLauncherAliases(manifest: { manifest: { application?: Record<string, any>[] } }): void {
  const app = manifest.manifest.application?.[0];
  const main = app?.activity?.find((a: any) => a.$['android:name'] === '.MainActivity');
  if (!app || !main) throw new Error('withLauncherIcons: MainActivity not found in the manifest; update the plugin');
  // Uma única instância do app: abrir pelo ícone, pelo acesso rápido ou por notificação reaproveita a mesma tarefa.
  main.$['android:launchMode'] = 'singleTask';
  if (app['activity-alias']?.some((a: any) => a.$['android:name'] === '.MainActivityDefault')) return;
  main['intent-filter'] = (main['intent-filter'] ?? []).filter(
    (f: any) => !f.category?.some((c: any) => c.$['android:name'] === 'android.intent.category.LAUNCHER'),
  );
  const alias = (name: string, icon: string, enabled: boolean) => ({
    $: {
      'android:name': name,
      'android:targetActivity': '.MainActivity',
      'android:enabled': String(enabled) as 'true' | 'false',
      'android:exported': 'true',
      'android:label': '@string/app_name',
      'android:icon': `@mipmap/${icon}`,
      'android:roundIcon': `@mipmap/${icon}_round`,
    },
    'intent-filter': [LAUNCHER_FILTER],
  });
  app['activity-alias'] = [...(app['activity-alias'] ?? []), alias('.MainActivityDefault', 'ic_launcher', true), alias('.MainActivityChristmas', 'ic_launcher_christmas', false)];
}

/** Writes the Christmas icon's resources into the generated android/ project. */
function writeChristmasIcon(projectRoot: string, resDir: string): void {
  const assets = join(projectRoot, 'assets', 'christmas');
  const put = (dir: string, name: string, from: string) => {
    mkdirSync(join(resDir, dir), { recursive: true });
    copyFileSync(join(assets, from), join(resDir, dir, name));
  };
  put('drawable-nodpi', 'ic_launcher_christmas_foreground.png', 'icon-foreground.png');
  put('drawable-nodpi', 'ic_launcher_christmas_monochrome.png', 'icon-monochrome.png');
  put('mipmap-xxxhdpi', 'ic_launcher_christmas.png', 'icon-legacy.png');
  put('mipmap-xxxhdpi', 'ic_launcher_christmas_round.png', 'icon-round.png');
  mkdirSync(join(resDir, 'values'), { recursive: true });
  writeFileSync(join(resDir, 'values', 'christmas_icon.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_christmas_background">${CHRISTMAS_RIBBON}</color>\n</resources>\n`);
  mkdirSync(join(resDir, 'mipmap-anydpi-v26'), { recursive: true });
  const adaptive = `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_christmas_background"/>\n    <foreground android:drawable="@drawable/ic_launcher_christmas_foreground"/>\n    <monochrome android:drawable="@drawable/ic_launcher_christmas_monochrome"/>\n</adaptive-icon>\n`;
  for (const name of ['ic_launcher_christmas', 'ic_launcher_christmas_round']) writeFileSync(join(resDir, 'mipmap-anydpi-v26', `${name}.xml`), adaptive);
}

export const withLauncherIcons: ConfigPlugin = (config) => {
  config = withAndroidManifest(config, (c) => {
    addLauncherAliases(c.modResults as any);
    return c;
  });
  return withDangerousMod(config, [
    'android',
    (c) => {
      writeChristmasIcon(c.modRequest.projectRoot, join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res'));
      return c;
    },
  ]);
};

/** Same as `palette` in `src/theme` (Expo's config loader can't import local TypeScript); a test keeps them equal. */
const PINE = '#073E2B';
const MINT = '#78FF9B';
const NIGHT = '#04251A';

/** Types the share sheet offers the Edji for: the ones the chat's attachments read (ADR 0009), and links and text. */
export const SHARE_TYPES = ['text/plain', 'text/csv', 'text/markdown', 'application/json', 'application/pdf', 'image/*'];

/** One item (`SEND`: a link, a text, a file) and several files at once (`SEND_MULTIPLE`). */
const SHARE_FILTERS = ['SEND', 'SEND_MULTIPLE'].map((action) => ({ action, category: ['DEFAULT'], data: SHARE_TYPES.map((mimeType) => ({ mimeType })) }));

/** Expo config. The version comes from package.json, the single source: bump it with `npm version`. */
const config: ExpoConfig = {
  name: 'Edji',
  slug: 'edji',
  version,
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  scheme: 'edji',
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'dev.edji.app',
  },
  android: {
    package: 'dev.edji.app',
    versionCode: versionCode(version),
    adaptiveIcon: {
      backgroundColor: PINE,
      foregroundImage: './assets/android-icon-foreground.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    permissions: ['android.permission.RECORD_AUDIO'],
    // "Compartilhar com o Edji" (ADR 0025): the share sheet of any app lists the Edji for the types the chat reads (ADR 0009).
    intentFilters: SHARE_FILTERS,
  },
  web: {
    favicon: './assets/favicon.png',
  },
  plugins: [
    // Embedded at build time, so the app never fetches a font (ADR 0014). `theme/typography.ts` and `EdjiFont.kt` use these file names.
    [
      'expo-font',
      {
        fonts: [
          ...['400Regular', '600SemiBold', '700Bold', '800ExtraBold'].map((w) => `./assets/fonts/BricolageGrotesque_${w}.ttf`),
          // The Feed's diagrams (ADR 0032): mono for details and arrow labels, a serif italic for the editorial note.
          ...['GeistMono_400Regular', 'GeistMono_500Medium', 'InstrumentSerif_400Regular_Italic'].map((f) => `./assets/fonts/${f}.ttf`),
        ],
      },
    ],
    // The system's splash: the Balloon on the same color as the app's `SplashArt`, which takes over (ADR 0014).
    // 213 dp of image puts the balloon at 128 dp, inside the circle Android 12 crops to.
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 213,
        backgroundColor: MINT,
        dark: { image: './assets/splash-icon-dark.png', backgroundColor: NIGHT },
      },
    ],
    'expo-sqlite',
    'expo-secure-store',
    // Camera for "Tirar foto" (ADR 0009); the gallery uses the system photo picker, which needs no permission.
    // Never pass `microphonePermission: false` here: the plugin would then block RECORD_AUDIO, which the voice session needs.
    ['expo-image-picker', { cameraPermission: 'O Edji usa a câmera para anexar fotos ao chat.' }],
    // The nutrition report: the system's share sheet (ADR 0015). expo-print needs no config.
    'expo-sharing',
  ],
};

export default withLauncherIcons(withReleaseSigning(config));
