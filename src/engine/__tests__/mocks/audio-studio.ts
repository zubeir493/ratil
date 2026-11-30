export const AudioStudioModule = {
  getPermissionsAsync: async () => ({ granted: true, canAskAgain: true, status: 'granted' }),
  requestPermissionsAsync: async () => ({ granted: true, canAskAgain: true, status: 'granted' }),
  startRecording: async () => ({ fileUri: '' }),
  stopRecording: async () => ({ fileUri: '' }),
};
