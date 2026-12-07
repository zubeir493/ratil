import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      'react-native': path.resolve(__dirname, 'src/engine/__tests__/mocks/react-native.ts'),
      'react-native-reanimated': path.resolve(__dirname, 'src/engine/__tests__/mocks/react-native-reanimated.ts'),
      'expo-haptics': path.resolve(__dirname, 'src/engine/__tests__/mocks/expo-haptics.ts'),
      'expo-audio': path.resolve(__dirname, 'src/engine/__tests__/mocks/expo-audio.ts'),
      'expo-clipboard': path.resolve(__dirname, 'src/engine/__tests__/mocks/expo-clipboard.ts'),
      'expo-sharing': path.resolve(__dirname, 'src/engine/__tests__/mocks/expo-sharing.ts'),
      'expo-device': path.resolve(__dirname, 'src/engine/__tests__/mocks/expo-device.ts'),
      'expo-file-system': path.resolve(__dirname, 'src/engine/__tests__/mocks/expo-file-system.ts'),
      'expo-asset': path.resolve(__dirname, 'src/engine/__tests__/mocks/expo-asset.ts'),
      'expo-sqlite': path.resolve(__dirname, 'src/engine/__tests__/mocks/expo-sqlite.ts'),
      'expo-modules-core': path.resolve(__dirname, 'src/engine/__tests__/mocks/expo-modules-core.ts'),
      '@siteed/audio-studio': path.resolve(__dirname, 'src/engine/__tests__/mocks/audio-studio.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    testTimeout: 30000,
    maxWorkers: 2,
  },
});
