import { ExpoConfig, ConfigContext } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Ratil',
  slug: 'ratil',
  version: '1.0.0',
  extra: {
    eas: {
      projectId: '85bbc1a7-c530-47f7-8280-e4369aa98244',
    },
  },
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.zubeyrpro.ratil',
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSMicrophoneUsageDescription:
        'Ratil listens to your Quran recitation on-device to track your position and flag memorization mistakes. Audio never leaves your device.',
    },
  },
  android: {
    package: 'com.zubeyrpro.ratil',
    adaptiveIcon: {
      backgroundColor: '#4A1120',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },
  web: {
    favicon: './assets/favicon.png',
  },
  plugins: [
    'expo-dev-client',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#4A1120',
        image: './assets/splash-transparent.png',
        imageWidth: 200,
      },
    ],
    [
      'expo-build-properties',
      {
        android: {
          buildArchs: ['arm64-v8a'], //, 'armeabi-v7a'], //When you build the .aab for Google Play later, change buildArchs to ['arm64-v8a', 'armeabi-v7a']
          enableMinifyInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
          useLegacyPackaging: true,
        },
      },
    ],
    [
      '@siteed/audio-studio',
      {
        enableBackgroundAudio: false,
        enableNotifications: false,
        enablePhoneStateHandling: false,
        enableDeviceDetection: false,
        iosBackgroundModes: {
          useAudio: false,
          useProcessing: false,
        },
        iosConfig: {
          microphonePermission:
            'Ratil listens to your Quran recitation on-device to track your position and flag memorization mistakes. Audio never leaves your device.',
        },
      },
    ],
    'onnxruntime-react-native',
    './plugins/withOnnxRuntimeFix',
    'expo-sqlite',
    'expo-sharing',
    [
      'expo-audio',
      {
        enableBackgroundPlayback: true,
        enableBackgroundRecording: false,
      },
    ],
  ],
});
