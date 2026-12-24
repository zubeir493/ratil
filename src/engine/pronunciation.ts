import type {
  CheckerEvent,
  MaddDetail,
  MemorizationErrorClass,
  PronunciationConfig,
  PronunciationErrorClass,
} from '@tilawa/core';

export type PronunciationFeedbackMode = 'off' | 'review' | 'live';

export const PRONUNCIATION_FEEDBACK_MODES: readonly PronunciationFeedbackMode[] = [
  'off',
  'review',
  'live',
];

export type PronunciationRuleGroup =
  | 'makharij'
  | 'harakat'
  | 'shadda'
  | 'madd'
  | 'tafkheem'
  | 'ghunna'
  | 'qalqalah';

export const DEFAULT_PRONUNCIATION_CLASSES: readonly PronunciationRuleGroup[] = [
  'makharij',
  'harakat',
  'shadda',
  'madd',
  'tafkheem',
  'ghunna',
  'qalqalah',
];

export type CheckerErrorCategory = 'memorization' | 'pronunciation';

const MEMORIZATION_ERROR_CLASSES = new Set<MemorizationErrorClass>([
  'wrong_word',
  'omitted_word',
  'added_word',
  'skipped_passage',
]);

export const PRONUNCIATION_GROUP_TO_ENGINE: Readonly<
  Record<PronunciationRuleGroup, readonly PronunciationErrorClass[]>
> = {
  makharij: [
    'consonant_h_ha',
    'consonant_ain_hamza',
    'consonant_sad_sin',
    'consonant_dad_dal',
    'consonant_ta_ta',
    'consonant_qaf_kaf',
    'consonant_dhal_zay',
    'consonant_tha_sin',
    'consonant_zha_dhal',
    'consonant_kha_ha',
    'consonant_shin_sin',
    'consonant_other',
  ],
  harakat: ['short_vowel', 'long_vowel', 'vowel_length'],
  shadda: ['missing_shadda'],
  madd: ['madd_natural'],
  tafkheem: ['tafkheem'],
  ghunna: ['ghunna'],
  qalqalah: ['qalqalah'],
};

const ENGINE_CLASS_TO_GROUP: ReadonlyMap<string, PronunciationRuleGroup> = (() => {
  const map = new Map<string, PronunciationRuleGroup>();
  for (const group of DEFAULT_PRONUNCIATION_CLASSES) {
    map.set(group, group);
    for (const engineClass of PRONUNCIATION_GROUP_TO_ENGINE[group]) {
      map.set(engineClass, group);
    }
  }
  return map;
})();

export function isMemorizationErrorClass(errorClass: string): boolean {
  return MEMORIZATION_ERROR_CLASSES.has(errorClass as MemorizationErrorClass);
}

export function isPronunciationRuleGroup(value: string): value is PronunciationRuleGroup {
  return DEFAULT_PRONUNCIATION_CLASSES.includes(value as PronunciationRuleGroup);
}

export function isPronunciationErrorClass(errorClass: string): boolean {
  return ENGINE_CLASS_TO_GROUP.has(errorClass);
}

export function categorizeCheckerErrorClass(errorClass: string): CheckerErrorCategory {
  return isPronunciationErrorClass(errorClass) ? 'pronunciation' : 'memorization';
}

export function groupPronunciationErrorClass(
  errorClass: string
): PronunciationRuleGroup | null {
  return ENGINE_CLASS_TO_GROUP.get(errorClass) ?? null;
}

export function normalizePronunciationClasses(
  input: unknown,
  fallback: readonly PronunciationRuleGroup[] = DEFAULT_PRONUNCIATION_CLASSES
): PronunciationRuleGroup[] {
  if (!Array.isArray(input)) {
    return [...fallback];
  }
  const seen = new Set<PronunciationRuleGroup>();
  for (const item of input) {
    if (typeof item !== 'string') continue;
    if (isPronunciationRuleGroup(item)) {
      seen.add(item);
    }
  }
  // Keep deterministic canonical ordering matching DEFAULT_PRONUNCIATION_CLASSES.
  return DEFAULT_PRONUNCIATION_CLASSES.filter((group) => seen.has(group));
}

export function togglePronunciationRuleSelection(
  current: readonly PronunciationRuleGroup[],
  ruleGroup: PronunciationRuleGroup
): PronunciationRuleGroup[] {
  const exists = current.includes(ruleGroup);
  if (exists && current.length <= 1) {
    return [...current];
  }
  return exists
    ? current.filter((item) => item !== ruleGroup)
    : normalizePronunciationClasses([...current, ruleGroup]);
}

export function expandUiPronunciationClassesToEngine(
  groups: readonly PronunciationRuleGroup[]
): PronunciationErrorClass[] {
  const out: PronunciationErrorClass[] = [];
  const seen = new Set<PronunciationErrorClass>();
  for (const group of groups) {
    const mapped = PRONUNCIATION_GROUP_TO_ENGINE[group];
    if (!mapped) continue;
    for (const cls of mapped) {
      if (!seen.has(cls)) {
        seen.add(cls);
        out.push(cls);
      }
    }
  }
  return out;
}

export function buildSessionPronunciationPolicy(
  feedback: PronunciationFeedbackMode,
  classes: readonly PronunciationRuleGroup[] = DEFAULT_PRONUNCIATION_CLASSES
): false | PronunciationConfig {
  if (feedback === 'off') {
    return false;
  }
  const expanded = expandUiPronunciationClassesToEngine(classes);
  if (expanded.length === 0) {
    return false;
  }
  return { classes: expanded };
}

export interface PronunciationNoteSummary {
  surah: number;
  ayah: number;
  word: number;
  ruleGroup: PronunciationRuleGroup;
  errorClass: string;
  expected?: string;
  observed?: string;
  madd?: MaddDetail;
  eventId: string;
}

export function toPronunciationNoteSummary(
  event: Pick<
    CheckerEvent,
    'id' | 'errorClass' | 'location' | 'expected' | 'observed' | 'madd'
  >
): PronunciationNoteSummary | null {
  const ruleGroup = groupPronunciationErrorClass(event.errorClass);
  if (!ruleGroup) {
    return null;
  }
  return {
    surah: event.location.surah,
    ayah: event.location.ayah,
    word: event.location.word,
    ruleGroup,
    errorClass: event.errorClass,
    expected: event.expected,
    observed: event.observed,
    madd: event.madd,
    eventId: event.id,
  };
}
