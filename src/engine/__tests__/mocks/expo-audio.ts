import type { AudioStatus } from 'expo-audio';

export class MockAudioPlayer {
  id = 'mock-player';
  playing = false;
  muted = false;
  loop = false;
  paused = true;
  isLoaded = true;
  isAudioSamplingSupported = false;
  isBuffering = false;
  currentTime = 0;
  duration = 3.2;
  volume = 1;
  playbackRate = 1;
  shouldCorrectPitch = true;
  currentStatus: AudioStatus = {
    id: 'mock-player',
    currentTime: 0,
    playbackState: 'idle',
    timeControlStatus: 'paused',
    reasonForWaitingToPlay: '',
    mute: false,
    duration: 3.2,
    playing: false,
    loop: false,
    didJustFinish: false,
    isBuffering: false,
    isLoaded: true,
    playbackRate: 1,
    shouldCorrectPitch: true,
    isLive: false,
    currentOffsetFromLive: null,
    error: null,
  };

  private listeners = new Set<(status: AudioStatus) => void>();

  play() {
    this.playing = true;
    this.paused = false;
  }

  pause() {
    this.playing = false;
    this.paused = true;
  }

  replace(_source: unknown) {}

  async seekTo(seconds: number) {
    this.currentTime = seconds;
  }

  setPlaybackRate(rate: number) {
    this.playbackRate = rate;
  }

  setActiveForLockScreen() {}
  updateLockScreenMetadata() {}
  clearLockScreenControls() {}

  addListener(event: string, listener: (status: AudioStatus) => void) {
    if (event === 'playbackStatusUpdate') {
      this.listeners.add(listener);
    }
    return {
      remove: () => {
        this.listeners.delete(listener);
      },
    };
  }

  emitStatus(partial: Partial<AudioStatus>) {
    const next = { ...this.currentStatus, ...partial };
    this.currentStatus = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  remove() {
    this.listeners.clear();
  }
}

export function createAudioPlayer() {
  return new MockAudioPlayer();
}

export async function setAudioModeAsync() {}
export async function setIsAudioActiveAsync() {}
