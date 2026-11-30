const { withMainApplication, withAppBuildGradle, createRunOncePlugin } = require('@expo/config-plugins');
const { mergeContents } = require('@expo/config-plugins/build/utils/generateCode');

/**
 * Ensures onnxruntime-react-native's ReactPackage is registered in MainApplication.kt
 * (expo-modules-autolinking skips it from react-native-config because of unimodule.json)
 * and avoids libc++_shared.so collisions between native C++ modules.
 */
const withOnnxRuntimeFix = (config) => {
  config = withMainApplication(config, (mod) => {
    let contents = mod.modResults.contents;

    if (!contents.includes('ai.onnxruntime.reactnative.OnnxruntimePackage')) {
      contents = mergeContents({
        src: contents,
        newSrc: 'import ai.onnxruntime.reactnative.OnnxruntimePackage',
        tag: 'onnxruntime-import',
        anchor: /^import expo\.modules\.ApplicationLifecycleDispatcher$/m,
        offset: 1,
        comment: '//',
      }).contents;
    }

    if (!contents.includes('OnnxruntimePackage()')) {
      contents = mergeContents({
        src: contents,
        newSrc: '          add(OnnxruntimePackage())',
        tag: 'onnxruntime-package',
        anchor: /PackageList\(this\)\.packages\.apply\s*\{/,
        offset: 1,
        comment: '//',
      }).contents;
    }

    mod.modResults.contents = contents;
    return mod;
  });

  config = withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      return mod;
    }
    if (!mod.modResults.contents.includes("pickFirsts += ['**/libc++_shared.so']")) {
      mod.modResults.contents = mergeContents({
        src: mod.modResults.contents,
        newSrc: "            pickFirsts += ['**/libc++_shared.so']",
        tag: 'ratil-libc-pickfirst',
        anchor: /useLegacyPackaging enableLegacyPackaging\.toBoolean\(\)/,
        offset: 1,
        comment: '            //',
      }).contents;
    }
    return mod;
  });

  return config;
};

module.exports = createRunOncePlugin(withOnnxRuntimeFix, 'with-onnxruntime-fix', '1.0.0');
