export type AppMode = 'listen' | 'recite' | 'test' | 'reveal' | 'alternate';

export type ReciteSubMode = 'free' | 'memorize' | 'takrar';

export const DEFAULT_APP_MODE: AppMode = 'recite';

export const APP_MODE_ORDER: readonly AppMode[] = [
  'listen',
  'recite',
  'test',
  'reveal',
  'alternate',
];

export function parsePersistedAppMode(raw: string | null | undefined): AppMode {
  const trimmed = raw?.trim();
  if (trimmed && (APP_MODE_ORDER as readonly string[]).includes(trimmed)) {
    return trimmed as AppMode;
  }
  return DEFAULT_APP_MODE;
}

export interface AppModeMeta {
  id: AppMode;
  labelEn: string;
  labelAr: string;
  subtitle: string;
  available: boolean;
  comingPhaseLabel?: string;
}

export const APP_MODE_META: Record<AppMode, AppModeMeta> = {
  listen: {
    id: 'listen',
    labelEn: 'Listen',
    labelAr: 'الاستماع',
    subtitle: 'Listen, loop, and pace with a Qari',
    available: true,
  },
  recite: {
    id: 'recite',
    labelEn: 'Recite',
    labelAr: 'التسميع',
    subtitle: 'Recite live with word tracking & mistakes',
    available: true,
  },
  test: {
    id: 'test',
    labelEn: 'Test',
    labelAr: 'الاختبار',
    subtitle: 'Audio or text prompts from your hifdh',
    available: true,
  },
  reveal: {
    id: 'reveal',
    labelEn: 'Reveal',
    labelAr: 'الكشف',
    subtitle: 'Auto-reveal words or ayahs mic-free',
    available: true,
  },
  alternate: {
    id: 'alternate',
    labelEn: 'Alternate',
    labelAr: 'التناوب',
    subtitle: 'Take turns back-and-forth with a Qari',
    available: true,
  },
};

export interface ModeTransitionResult {
  changed: boolean;
  previousMode: AppMode;
  nextMode: AppMode;
  stoppedActiveSessions: boolean;
}

/**
 * Central synchronous mode-switch guard. Always invokes `stopAllActiveSessions()`
 * before entering another mode so timers, audio capture, ONNX sessions, and error gates
 * cannot leak across modes.
 */
export function runModeTransition(
  currentMode: AppMode,
  nextMode: AppMode,
  stopAllActiveSessions: () => void
): ModeTransitionResult {
  if (currentMode === nextMode) {
    return {
      changed: false,
      previousMode: currentMode,
      nextMode,
      stoppedActiveSessions: false,
    };
  }
  stopAllActiveSessions();
  return {
    changed: true,
    previousMode: currentMode,
    nextMode,
    stoppedActiveSessions: true,
  };
}
