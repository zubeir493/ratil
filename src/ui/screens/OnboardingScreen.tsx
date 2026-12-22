import React, { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  ArrowLeft,
  BookMarked,
  Check,
  Compass,
  Crown,
  Globe,
  Minus,
  Plus,
  SlidersHorizontal,
  Sprout,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RatilButton, StatusPill } from '@/components/ui';
import { getRatilDatabase } from '@/data/db';
import { TOTAL_MUSHAF_PAGES } from '@/data/mushafRepository';
import { RATIL_LOGO_CLIP_PATH, RATIL_LOGO_VIEWBOX } from '@/data/ratilLogoPaths';
import {
  ALL_JUZ_LIST,
  DEFAULT_DAILY_NEW_GOAL_PAGES,
  DEFAULT_DAILY_REVISION_GOAL_PAGES,
  buildMemorizedPagesFromJuz,
  computeJuzListFromMode,
  estimateKhatmaDays,
  getJuzSpanSummary,
  inferJuzModeFromList,
  normalizeDailyNewGoalPages,
  normalizeDailyRevisionGoalPages,
  normalizeMemorizedJuz,
  type DailyNewGoalPages,
  type JourneyLevel,
  type UserProfileRecord,
} from '@/hifdh/dailyPlan';
import { useI18n, type TranslationKey } from '@/i18n/useI18n';
import { flushUxStateSync, patchUxState } from '@/state/uxPersistence';
import { triggerRatilHaptic } from '@/theme/motion';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import {
  HafizRosetteStage,
  KhatmaHorizonStage,
  MurajaahOrbitStage,
  SacredAscentStage,
} from '@/ui/components/OnboardingVisualStages';

export interface OnboardingScreenProps {
  visible: boolean;
  theme: ThemePalette;
  isEditing?: boolean;
  initialProfile?: UserProfileRecord | null;
  onComplete: (profile: UserProfileRecord) => void;
  onSkip: (profile?: UserProfileRecord) => void;
}

type OnboardingStep = 1 | 2 | 3;
type NewGoalPreset = 0 | 0.5 | 1 | 'custom';
type RevisionPreset = 5 | 10 | 20 | 'custom';

const NEW_GOAL_PRESETS: readonly {
  id: NewGoalPreset;
  heroNum?: string;
  labelKey: TranslationKey;
  subKey: TranslationKey;
}[] = [
  {
    id: 0,
    heroNum: '0',
    labelKey: 'onboarding.goalRevisionOnly',
    subKey: 'onboarding.goalRevisionOnlySub',
  },
  {
    id: 0.5,
    heroNum: '½',
    labelKey: 'onboarding.goalHalfPage',
    subKey: 'onboarding.goalHalfPageSub',
  },
  {
    id: 1,
    heroNum: '1',
    labelKey: 'onboarding.goalOnePage',
    subKey: 'onboarding.goalOnePageSub',
  },
  {
    id: 'custom',
    labelKey: 'onboarding.goalCustomPages',
    subKey: 'onboarding.goalCustomPagesSub',
  },
];

const CUSTOM_NEW_PAGE_CHIPS = [2, 3, 5, 10, 20] as const;

const REVISION_PRESETS: readonly {
  id: RevisionPreset;
  pages?: number;
  heroNum?: string;
  labelKey: TranslationKey;
  subKey: TranslationKey;
}[] = [
  {
    id: 5,
    pages: 5,
    heroNum: '5',
    labelKey: 'onboarding.rev5Pages',
    subKey: 'onboarding.rev5PagesSub',
  },
  {
    id: 10,
    pages: 10,
    heroNum: '10',
    labelKey: 'onboarding.revHalfJuz',
    subKey: 'onboarding.revHalfJuzSub',
  },
  {
    id: 20,
    pages: 20,
    heroNum: '20',
    labelKey: 'onboarding.revFullJuz',
    subKey: 'onboarding.revFullJuzSub',
  },
  {
    id: 'custom',
    labelKey: 'onboarding.revCustom',
    subKey: 'onboarding.revCustomSub',
  },
];

const SCRUBBER_MARKERS = [1, 5, 10, 15, 20, 25, 30] as const;
const REV_SLIDER_MARKS = [1, 5, 10, 20, 30] as const;

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

function normalizeDigits(raw: string): string {
  return raw.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_MAP[ch] ?? ch).replace(/[^0-9]/g, '');
}

function parseNewPreset(pages: DailyNewGoalPages): NewGoalPreset {
  if (pages === 0 || pages === 0.5 || pages === 1) return pages;
  return 'custom';
}

function parseRevPresetForPages(pages: number): RevisionPreset {
  if (pages === 5 || pages === 10 || pages === 20) return pages;
  return 'custom';
}

function clampJuz(val: number): number {
  return Math.max(1, Math.min(30, Math.trunc(val)));
}

export function OnboardingScreen({
  visible,
  theme,
  isEditing = false,
  initialProfile = null,
  onComplete,
  onSkip,
}: OnboardingScreenProps) {
  const insets = useSafeAreaInsets();
  const tok = getRatilTokens(theme);
  const { language, isRTL, dirStyle, textAlign, t, setLanguage, formatSurahName } = useI18n();

  const [step, setStep] = useState<OnboardingStep>(1);
  const [journeyLevel, setJourneyLevel] = useState<JourneyLevel>('starting');

  // Step 1 Partial: single unified Custom Span (range)
  const [rangeFrom, setRangeFrom] = useState<number>(30);
  const [rangeTo, setRangeTo] = useState<number>(30);

  // Step 2 New Memorization: 0, 0.5, 1, or custom (2..40 pages/day)
  const [newPreset, setNewPreset] = useState<NewGoalPreset>(() =>
    parseNewPreset(DEFAULT_DAILY_NEW_GOAL_PAGES)
  );
  const [customNewPagesText, setCustomNewPagesText] = useState('3');

  // Step 3 Revision
  const [revPreset, setRevPreset] = useState<RevisionPreset>(5);
  const [customPagesText, setCustomPagesText] = useState('15');
  const [saving, setSaving] = useState(false);

  const isRTLRef = useRef<boolean>(isRTL);
  isRTLRef.current = isRTL;

  // Step 1 Partial scrubber refs
  const trackRef = useRef<ComponentRef<typeof View> | null>(null);
  const trackMetricsRef = useRef<{ measured: boolean; pageX: number; width: number }>({
    measured: false,
    pageX: 0,
    width: 280,
  });
  const rangeFromRef = useRef<number>(rangeFrom);
  const rangeToRef = useRef<number>(rangeTo);
  const activeRangeThumbRef = useRef<'from' | 'to'>('to');
  const lastHapticSnapRef = useRef<string>('');

  rangeFromRef.current = rangeFrom;
  rangeToRef.current = rangeTo;

  // Step 3 Revision scrubber refs
  const revTrackRef = useRef<ComponentRef<typeof View> | null>(null);
  const revMetricsRef = useRef<{ measured: boolean; pageX: number; width: number }>({
    measured: false,
    pageX: 0,
    width: 280,
  });
  const lastRevPagesRef = useRef<number>(5);

  const measureBoxWindow = useCallback(
    (
      refObj: React.RefObject<ComponentRef<typeof View> | null>,
      metricsRef: React.MutableRefObject<{ measured: boolean; pageX: number; width: number }>
    ) => {
      refObj.current?.measureInWindow((x: number, _y: number, width: number) => {
        if (Number.isFinite(width) && width > 20) {
          metricsRef.current = { measured: true, pageX: x, width };
        }
      });
    },
    []
  );

  useEffect(() => {
    if (!visible) return;
    setStep(1);
    setSaving(false);
    if (initialProfile) {
      setJourneyLevel(initialProfile.journeyLevel);
      if (initialProfile.journeyLevel === 'partial') {
        const inferred = inferJuzModeFromList(initialProfile.memorizedJuz);
        setRangeFrom(inferred.rangeFrom);
        setRangeTo(inferred.rangeTo);
      } else {
        setRangeFrom(30);
        setRangeTo(30);
      }
      const normalizedNew = normalizeDailyNewGoalPages(
        initialProfile.journeyLevel,
        initialProfile.dailyNewGoalPages
      );
      setNewPreset(parseNewPreset(normalizedNew));
      setCustomNewPagesText(String(normalizedNew >= 2 ? normalizedNew : 3));

      const rev = normalizeDailyRevisionGoalPages(initialProfile.dailyRevisionGoalPages);
      setRevPreset(parseRevPresetForPages(rev));
      setCustomPagesText(String(rev === 5 || rev === 10 || rev === 20 ? 15 : rev));
    } else {
      setJourneyLevel('starting');
      setRangeFrom(30);
      setRangeTo(30);
      setNewPreset(parseNewPreset(DEFAULT_DAILY_NEW_GOAL_PAGES));
      setCustomNewPagesText('3');
      setRevPreset(DEFAULT_DAILY_REVISION_GOAL_PAGES);
      setCustomPagesText('15');
    }
  }, [initialProfile, visible]);

  const selectedJuz = useMemo(() => {
    if (journeyLevel === 'hafiz') return [...ALL_JUZ_LIST];
    if (journeyLevel === 'starting') return [];
    return computeJuzListFromMode('range', 1, rangeFrom, rangeTo);
  }, [journeyLevel, rangeFrom, rangeTo]);

  const selectedJuzSet = useMemo(() => new Set(selectedJuz), [selectedJuz]);

  const juzSpanSummary = useMemo(() => {
    if (journeyLevel !== 'partial') return null;
    return getJuzSpanSummary(selectedJuz);
  }, [journeyLevel, selectedJuz]);

  const effectiveNewGoalPages = useMemo<DailyNewGoalPages>(() => {
    if (journeyLevel === 'hafiz') return 0;
    if (newPreset !== 'custom') return newPreset;
    const parsed = Number(normalizeDigits(customNewPagesText));
    return normalizeDailyNewGoalPages('partial', Number.isFinite(parsed) && parsed >= 1 ? parsed : 3);
  }, [customNewPagesText, journeyLevel, newPreset]);

  const effectiveRevisionPages = useMemo(() => {
    if (revPreset !== 'custom') return revPreset;
    const parsed = Number(normalizeDigits(customPagesText));
    return normalizeDailyRevisionGoalPages(Number.isFinite(parsed) && parsed > 0 ? parsed : 15);
  }, [customPagesText, revPreset]);

  const memorizedPagesCount = useMemo(() => {
    if (journeyLevel === 'hafiz') return TOTAL_MUSHAF_PAGES;
    if (journeyLevel === 'partial') return buildMemorizedPagesFromJuz(selectedJuz).length;
    return 0;
  }, [journeyLevel, selectedJuz]);

  const memorizedPoolPages = useMemo(() => {
    if (journeyLevel === 'hafiz') return TOTAL_MUSHAF_PAGES;
    if (journeyLevel === 'partial') return Math.max(20, memorizedPagesCount);
    return Math.max(20, Math.round((effectiveNewGoalPages || 1) * 30));
  }, [effectiveNewGoalPages, journeyLevel, memorizedPagesCount]);

  const cycleDays = Math.max(1, Math.ceil(memorizedPoolPages / effectiveRevisionPages));
  const remainingKhatmaPages = Math.max(0, TOTAL_MUSHAF_PAGES - memorizedPagesCount);
  const estimatedKhatmaDays = estimateKhatmaDays(remainingKhatmaPages, effectiveNewGoalPages);

  const formattedKhatmaDuration = useMemo(() => {
    if (!estimatedKhatmaDays) return null;
    if (estimatedKhatmaDays < 45) {
      return t('onboarding.khatmaDays', { count: estimatedKhatmaDays });
    }
    const totalMonths = Math.max(1, Math.round(estimatedKhatmaDays / 30));
    if (totalMonths < 12) {
      return t('onboarding.khatmaMonths', { count: totalMonths });
    }
    const years = Math.floor(totalMonths / 12);
    const months = totalMonths % 12;
    if (months === 0) {
      return t('onboarding.khatmaYearsOnly', { years });
    }
    return t('onboarding.khatmaYearsMonths', { years, months });
  }, [estimatedKhatmaDays, t]);

  const totalVisibleSteps = journeyLevel === 'hafiz' ? 2 : 3;
  const visibleStepNumber = journeyLevel === 'hafiz' && step === 3 ? 2 : step;

  const computeRatioFromTouch = (
    pageX: number,
    fallbackLocX: number,
    metrics: { measured: boolean; pageX: number; width: number }
  ) => {
    const effectiveWidth = Math.max(120, metrics.width);
    const localX = metrics.measured ? pageX - metrics.pageX : fallbackLocX;
    return Math.max(0, Math.min(0.9999, localX / effectiveWidth));
  };

  // Step 1 Partial Ribbon Scrubber (Custom Span only, RTL-aware)
  const applyJuzFromScrubRatio = useCallback(
    (pageX: number, fallbackLocX: number, isStart: boolean) => {
      const ratio = computeRatioFromTouch(pageX, fallbackLocX, trackMetricsRef.current);
      const tickIdx = Math.floor(ratio * 30);
      const touchedJuz = clampJuz(isRTLRef.current ? 30 - tickIdx : 1 + tickIdx);

      const currentFrom = Math.min(rangeFromRef.current, rangeToRef.current);
      const currentTo = Math.max(rangeFromRef.current, rangeToRef.current);
      if (isStart) {
        const distFrom = Math.abs(touchedJuz - currentFrom);
        const distTo = Math.abs(touchedJuz - currentTo);
        if (distFrom < distTo) {
          activeRangeThumbRef.current = 'from';
        } else if (distTo < distFrom) {
          activeRangeThumbRef.current = 'to';
        } else {
          activeRangeThumbRef.current = touchedJuz < currentFrom ? 'from' : 'to';
        }
      }

      if (activeRangeThumbRef.current === 'from') {
        const nextFrom = Math.min(touchedJuz, currentTo);
        const snapKey = `rf-${nextFrom}-${currentTo}`;
        if (snapKey !== lastHapticSnapRef.current) {
          lastHapticSnapRef.current = snapKey;
          triggerRatilHaptic('selection');
        }
        setRangeFrom(nextFrom);
        setRangeTo(currentTo);
      } else {
        const nextTo = Math.max(touchedJuz, currentFrom);
        const snapKey = `rt-${currentFrom}-${nextTo}`;
        if (snapKey !== lastHapticSnapRef.current) {
          lastHapticSnapRef.current = snapKey;
          triggerRatilHaptic('selection');
        }
        setRangeFrom(currentFrom);
        setRangeTo(nextTo);
      }
    },
    []
  );

  const scrubberPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          lastHapticSnapRef.current = '';
          measureBoxWindow(trackRef, trackMetricsRef);
          applyJuzFromScrubRatio(evt.nativeEvent.pageX, evt.nativeEvent.locationX, true);
        },
        onPanResponderMove: (evt) => {
          applyJuzFromScrubRatio(evt.nativeEvent.pageX, evt.nativeEvent.locationX, false);
        },
      }),
    [applyJuzFromScrubRatio, measureBoxWindow]
  );

  // Step 3 Revision Pages Interactive Scrubber (1..30 pages/day)
  const applyRevPagesFromTouch = useCallback((pageX: number, fallbackLocX: number) => {
    const ratio = computeRatioFromTouch(pageX, fallbackLocX, revMetricsRef.current);
    const normalized = isRTLRef.current ? 1 - ratio : ratio;
    const pages = Math.max(1, Math.min(30, Math.round(normalized * 29) + 1));
    if (pages !== lastRevPagesRef.current) {
      lastRevPagesRef.current = pages;
      triggerRatilHaptic('selection');
      if (pages === 5 || pages === 10 || pages === 20) {
        setRevPreset(pages);
      } else {
        setRevPreset('custom');
        setCustomPagesText(String(pages));
      }
    }
  }, []);

  const revSliderPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          measureBoxWindow(revTrackRef, revMetricsRef);
          applyRevPagesFromTouch(evt.nativeEvent.pageX, evt.nativeEvent.locationX);
        },
        onPanResponderMove: (evt) => {
          applyRevPagesFromTouch(evt.nativeEvent.pageX, evt.nativeEvent.locationX);
        },
      }),
    [applyRevPagesFromTouch, measureBoxWindow]
  );

  const nudgeRangeEndpoint = (which: 'from' | 'to', delta: number) => {
    triggerRatilHaptic('selection');
    if (which === 'from') {
      setRangeFrom((prev) => Math.min(clampJuz(prev + delta), rangeTo));
    } else {
      setRangeTo((prev) => Math.max(clampJuz(prev + delta), rangeFrom));
    }
  };

  const handleSelectJourney = (next: JourneyLevel) => {
    triggerRatilHaptic('selection');
    setJourneyLevel(next);
    if (next === 'hafiz') {
      setNewPreset(0);
    } else if (next === 'starting' && newPreset === 0 && !isEditing) {
      setNewPreset(parseNewPreset(DEFAULT_DAILY_NEW_GOAL_PAGES));
    }
  };

  const nudgeCustomNewPages = (delta: number) => {
    triggerRatilHaptic('selection');
    const cur = effectiveNewGoalPages >= 1 ? Math.round(effectiveNewGoalPages) : 2;
    const next = Math.max(2, Math.min(40, cur + delta));
    setNewPreset('custom');
    setCustomNewPagesText(String(next));
  };

  const handleBack = () => {
    triggerRatilHaptic('selection');
    if (step === 3) {
      setStep(journeyLevel === 'hafiz' ? 1 : 2);
      return;
    }
    if (step === 2) {
      setStep(1);
    }
  };

  const handleNext = () => {
    if (step === 1) {
      triggerRatilHaptic('selection');
      setStep(journeyLevel === 'hafiz' ? 3 : 2);
      return;
    }
    if (step === 2) {
      triggerRatilHaptic('selection');
      setStep(3);
    }
  };

  const handleFinish = async () => {
    if (saving) return;
    setSaving(true);
    triggerRatilHaptic('fabPress');
    try {
      const normalizedJuz = normalizeMemorizedJuz(journeyLevel, selectedJuz);
      const db = await getRatilDatabase();
      const { profile } = await db.saveUserProfileAndSeedPlan({
        journeyLevel,
        memorizedJuz: normalizedJuz,
        dailyNewGoalPages: journeyLevel === 'hafiz' ? 0 : effectiveNewGoalPages,
        dailyRevisionGoalPages: effectiveRevisionPages,
        skipped: false,
      });
      patchUxState({ hasCompletedOnboarding: true });
      flushUxStateSync();
      onComplete(profile);
    } finally {
      setSaving(false);
    }
  };

  const handleSkipPress = async () => {
    if (saving) return;
    if (isEditing) {
      onSkip();
      return;
    }
    setSaving(true);
    triggerRatilHaptic('selection');
    try {
      const db = await getRatilDatabase();
      const existing = await db.getUserProfile();
      if (existing) {
        patchUxState({ hasCompletedOnboarding: true });
        flushUxStateSync();
        onSkip(existing);
        return;
      }
      const { profile } = await db.saveUserProfileAndSeedPlan({
        journeyLevel: 'starting',
        memorizedJuz: [],
        dailyNewGoalPages: DEFAULT_DAILY_NEW_GOAL_PAGES,
        dailyRevisionGoalPages: DEFAULT_DAILY_REVISION_GOAL_PAGES,
        skipped: true,
      });
      patchUxState({ hasCompletedOnboarding: true });
      flushUxStateSync();
      onSkip(profile);
    } finally {
      setSaving(false);
    }
  };

  const nudgeCustomPages = (delta: number) => {
    triggerRatilHaptic('selection');
    const next = normalizeDailyRevisionGoalPages(effectiveRevisionPages + delta);
    setCustomPagesText(String(next));
  };

  const stepTitle =
    step === 1
      ? isEditing
        ? t('onboarding.editPlanTitle')
        : t('onboarding.step1Title')
      : step === 2
        ? t('onboarding.step2Title')
        : t('onboarding.step3Title');

  const stepSubtitle =
    step === 1
      ? t('onboarding.step1Subtitle')
      : step === 2
        ? t('onboarding.step2Subtitle')
        : t('onboarding.step3Subtitle');

  if (!visible) {
    return null;
  }

  const orderedJuzTicks = isRTL ? [...ALL_JUZ_LIST].reverse() : ALL_JUZ_LIST;
  const orderedScaleMarks = isRTL ? [...SCRUBBER_MARKERS].reverse() : SCRUBBER_MARKERS;
  const orderedRevMarks = isRTL ? [...REV_SLIDER_MARKS].reverse() : REV_SLIDER_MARKS;

  const juzRangeBadgeText =
    juzSpanSummary === null
      ? ''
      : juzSpanSummary.startJuz === juzSpanSummary.endJuz
        ? t('onboarding.juzRangeSingle', { juz: juzSpanSummary.startJuz })
        : t('onboarding.juzRangeMulti', {
            from: juzSpanSummary.startJuz,
            to: juzSpanSummary.endJuz,
          });

  const sliderFillPct = Math.round(((Math.min(30, effectiveRevisionPages) - 1) / 29) * 100);

  const content = (
    <KeyboardAvoidingView
      style={[
        styles.root,
        dirStyle,
        {
          backgroundColor: tok.mushafPaper,
          paddingTop: Math.max(insets.top, 14),
          paddingBottom: Math.max(insets.bottom, 14),
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Editorial Top Bar */}
      <View style={styles.topBar}>
        <View style={styles.topLeftSlot}>
          {step > 1 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.back')}
              onPress={handleBack}
              style={({ pressed }) => [
                styles.circleActionBtn,
                { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
                pressed && { opacity: 0.72 },
              ]}
            >
              <ArrowLeft
                size={18}
                strokeWidth={1.85}
                color={tok.mushafInk}
                style={isRTL ? { transform: [{ scaleX: -1 }] } : undefined}
              />
            </Pressable>
          ) : !isEditing ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('settings.language')}
              onPress={() => {
                triggerRatilHaptic('selection');
                setLanguage(language === 'en' ? 'ar' : 'en');
              }}
              style={({ pressed }) => [
                styles.langPill,
                { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
                pressed && { opacity: 0.75 },
              ]}
            >
              <Globe size={13} strokeWidth={1.8} color={tok.accentText} />
              <Text style={[styles.langPillText, { color: tok.accentText }]}>
                {language === 'en' ? t('settings.langAr') : t('settings.langEn')}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.crestCluster}>
          <Svg width={36} height={28} viewBox={RATIL_LOGO_VIEWBOX}>
            <Path
              d={RATIL_LOGO_CLIP_PATH}
              fill={tok.isDark ? tok.brandGold : tok.brandPrimary}
              clipRule="nonzero"
            />
          </Svg>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isEditing ? t('common.cancel') : t('common.skip')}
          disabled={saving}
          onPress={() => void handleSkipPress()}
          style={({ pressed }) => [styles.skipBtn, pressed && { opacity: 0.65 }]}
        >
          <Text style={[styles.skipText, { color: tok.textMuted }]}>
            {isEditing ? t('common.cancel') : t('common.skip')}
          </Text>
        </Pressable>
      </View>

      {/* Segmented Capsule Step Indicator */}
      <View style={styles.stepPillRow}>
        <View style={styles.stepCapsules}>
          {Array.from({ length: totalVisibleSteps }, (_, i) => {
            const idx = i + 1;
            const active = idx === visibleStepNumber;
            const completed = idx < visibleStepNumber;
            return (
              <View
                key={idx}
                style={[
                  styles.stepCapsule,
                  {
                    width: active ? 28 : 10,
                    backgroundColor: active
                      ? tok.brandPrimary
                      : completed
                        ? tok.brandGold
                        : tok.hairline,
                  },
                ]}
              />
            );
          })}
        </View>
        <Text style={[styles.stepCounter, { color: tok.textMuted }]}>
          {t('onboarding.stepOf', {
            current: visibleStepNumber,
            total: totalVisibleSteps,
          })}
        </Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollPad}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.scrollContent, dirStyle]}>
          <View style={styles.headingBlock}>
            <Text style={[styles.title, { color: tok.mushafInk, textAlign }]}>
              {stepTitle}
            </Text>
            <Text style={[styles.subtitle, { color: tok.textMuted, textAlign }]}>
              {stepSubtitle}
            </Text>
          </View>

          {/* STEP 1: Journey Level + Tailored Visual */}
          {step === 1 && (
            <View style={styles.sectionStack}>
              <View style={styles.journeyCardsStack}>
                {(
                  [
                    {
                      id: 'starting' as const,
                      icon: Sprout,
                      titleKey: 'onboarding.journeyStarting' as const,
                      subKey: 'onboarding.journeyStartingSub' as const,
                    },
                    {
                      id: 'partial' as const,
                      icon: BookMarked,
                      titleKey: 'onboarding.journeyPartial' as const,
                      subKey: 'onboarding.journeyPartialSub' as const,
                    },
                    {
                      id: 'hafiz' as const,
                      icon: Crown,
                      titleKey: 'onboarding.journeyHafiz' as const,
                      subKey: 'onboarding.journeyHafizSub' as const,
                    },
                  ] as const
                ).map((item) => {
                  const active = journeyLevel === item.id;
                  const IconComp = item.icon;
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      onPress={() => handleSelectJourney(item.id)}
                      style={({ pressed }) => [
                        styles.journeyCard,
                        {
                          backgroundColor: active ? tok.roseVeil : tok.surfaceChrome,
                          borderColor: active ? tok.brandPrimary : tok.hairline,
                        },
                        pressed && !active && { opacity: 0.84 },
                      ]}
                    >
                      <View
                        style={[
                          styles.medallionIcon,
                          {
                            backgroundColor: active ? tok.brandPrimary : tok.surfaceElevated,
                            borderColor: active ? tok.brandPrimary : tok.hairline,
                          },
                        ]}
                      >
                        <IconComp
                          size={19}
                          strokeWidth={1.85}
                          color={active ? tok.onBrand : tok.accentText}
                        />
                      </View>

                      <View style={styles.optionTextCol}>
                        <Text
                          style={[
                            styles.optionTitle,
                            { color: active ? tok.accentText : tok.mushafInk, textAlign },
                          ]}
                        >
                          {t(item.titleKey)}
                        </Text>
                        <Text
                          style={[styles.optionSub, { color: tok.textMuted, textAlign }]}
                          numberOfLines={2}
                        >
                          {t(item.subKey)}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.checkCircle,
                          {
                            backgroundColor: active ? tok.brandPrimary : 'transparent',
                            borderColor: active ? tok.brandPrimary : tok.borderStrong,
                          },
                        ]}
                      >
                        {active && <Check size={13} strokeWidth={2.7} color={tok.onBrand} />}
                      </View>
                    </Pressable>
                  );
                })}
              </View>

              {/* Step 1A: Minimal Editorial Mihrab Arch + 7 Slender Steps */}
              {journeyLevel === 'starting' && (
                <SacredAscentStage
                  tok={tok}
                  arabicQuote="«يُقَالُ لِصَاحِبِ الْقُرْآنِ: اقْرَأْ وَارْتَقِ»"
                  subtitle={t('onboarding.hadithTranslation')}
                  source={t('onboarding.hadithSource')}
                />
              )}

              {/* Step 1B: Partial — Clean Custom Span Juz Ribbon Scrubber + Steppers (NO 3 tabs) */}
              {journeyLevel === 'partial' && (
                <View
                  style={[
                    styles.juzAtlasCard,
                    { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
                  ]}
                >
                  <View style={styles.heroReadout}>
                    <View style={styles.heroReadoutTop}>
                      <Text style={[styles.heroCountText, { color: tok.mushafInk }]}>
                        {t('onboarding.juzCountLabel', { count: selectedJuz.length })}
                      </Text>
                      {juzRangeBadgeText.length > 0 && (
                        <StatusPill
                          label={juzRangeBadgeText}
                          theme={theme}
                          variant="range"
                        />
                      )}
                    </View>

                    {juzSpanSummary && (
                      <View
                        style={[
                          styles.surahSpanPill,
                          { backgroundColor: tok.goldTintBg, borderColor: tok.goldTintBorder },
                        ]}
                      >
                        <Compass size={13} strokeWidth={1.85} color={tok.brandGoldText} />
                        <Text
                          style={[styles.surahSpanText, { color: tok.brandGoldText }]}
                          numberOfLines={1}
                        >
                          {t('onboarding.juzSurahSpan', {
                            fromSurah: formatSurahName(juzSpanSummary.firstSurahId),
                            toSurah: formatSurahName(juzSpanSummary.lastSurahId),
                            pages: juzSpanSummary.pageCount,
                          })}
                        </Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.scrubberSection}>
                    <View
                      ref={trackRef}
                      onLayout={(e) => {
                        const w = e.nativeEvent.layout.width;
                        if (Number.isFinite(w) && w > 20) {
                          trackMetricsRef.current.width = w;
                        }
                        measureBoxWindow(trackRef, trackMetricsRef);
                      }}
                      style={[
                        styles.ribbonTrackOuter,
                        { backgroundColor: tok.surfaceElevated, borderColor: tok.hairline },
                      ]}
                      {...scrubberPanResponder.panHandlers}
                    >
                      <View pointerEvents="none" style={styles.ribbonSegmentsRow}>
                        {orderedJuzTicks.map((juz) => {
                          const selected = selectedJuzSet.has(juz);
                          const isMajorBoundary = juz % 5 === 0 && juz < 30;
                          return (
                            <View
                              key={juz}
                              style={[
                                styles.ribbonSegment,
                                {
                                  backgroundColor: selected
                                    ? tok.brandPrimary
                                    : tok.isDark
                                      ? '#2E2629'
                                      : '#E9E1DC',
                                  borderRightWidth: isMajorBoundary ? 1 : 0,
                                  borderRightColor: selected
                                    ? tok.onBrand
                                    : tok.surfaceChrome,
                                },
                              ]}
                            >
                              {selected && (
                                <View
                                  style={[
                                    styles.ribbonGoldCap,
                                    { backgroundColor: tok.brandGold },
                                  ]}
                                />
                              )}
                            </View>
                          );
                        })}
                      </View>
                    </View>

                    <View style={styles.scrubberScaleRow}>
                      {orderedScaleMarks.map((mark) => (
                        <Text
                          key={mark}
                          style={[
                            styles.scrubberScaleLabel,
                            {
                              color: selectedJuzSet.has(mark)
                                ? tok.accentText
                                : tok.textMuted,
                              fontFamily: selectedJuzSet.has(mark)
                                ? FONT_FAMILIES.monoMedium
                                : FONT_FAMILIES.monoRegular,
                            },
                          ]}
                        >
                          {mark}
                        </Text>
                      ))}
                    </View>

                    <Text style={[styles.dragHintText, { color: tok.textMuted }]}>
                      {t('onboarding.juzDragHint')}
                    </Text>
                  </View>

                  <View style={styles.rangeSteppersRow}>
                    <View
                      style={[
                        styles.endpointStepperBox,
                        { backgroundColor: tok.surfaceElevated, borderColor: tok.hairline },
                      ]}
                    >
                      <Text style={[styles.endpointLabel, { color: tok.textMuted }]}>
                        {t('onboarding.juzFromStepper')}
                      </Text>
                      <View style={styles.endpointControls}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => nudgeRangeEndpoint('from', -1)}
                          style={[
                            styles.miniStepperBtn,
                            { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
                          ]}
                        >
                          <Minus size={14} strokeWidth={2.2} color={tok.mushafInk} />
                        </Pressable>
                        <Text style={[styles.endpointValue, { color: tok.mushafInk }]}>
                          {Math.min(rangeFrom, rangeTo)}
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => nudgeRangeEndpoint('from', 1)}
                          style={[
                            styles.miniStepperBtn,
                            { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
                          ]}
                        >
                          <Plus size={14} strokeWidth={2.2} color={tok.mushafInk} />
                        </Pressable>
                      </View>
                    </View>

                    <View
                      style={[
                        styles.endpointStepperBox,
                        { backgroundColor: tok.surfaceElevated, borderColor: tok.hairline },
                      ]}
                    >
                      <Text style={[styles.endpointLabel, { color: tok.textMuted }]}>
                        {t('onboarding.juzToStepper')}
                      </Text>
                      <View style={styles.endpointControls}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => nudgeRangeEndpoint('to', -1)}
                          style={[
                            styles.miniStepperBtn,
                            { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
                          ]}
                        >
                          <Minus size={14} strokeWidth={2.2} color={tok.mushafInk} />
                        </Pressable>
                        <Text style={[styles.endpointValue, { color: tok.mushafInk }]}>
                          {Math.max(rangeFrom, rangeTo)}
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => nudgeRangeEndpoint('to', 1)}
                          style={[
                            styles.miniStepperBtn,
                            { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
                          ]}
                        >
                          <Plus size={14} strokeWidth={2.2} color={tok.mushafInk} />
                        </Pressable>
                      </View>
                    </View>
                  </View>
                </View>
              )}

              {/* Step 1C: Full Hafiz — 30-Juz Radial Seal */}
              {journeyLevel === 'hafiz' && (
                <HafizRosetteStage
                  tok={tok}
                  caption={t('onboarding.journeyHafizSub')}
                  juzLabel={language === 'ar' ? 'جزء · ٦٠٤ صفحة' : 'JUZ · 604 PAGES'}
                />
              )}
            </View>
          )}

          {/* STEP 2: Non-Touchable Khatma Horizon Visualizer + Flexible Unlimited New Pages Grid */}
          {step === 2 && (
            <View style={styles.sectionStack}>
              <KhatmaHorizonStage
                tok={tok}
                eyebrow={
                  effectiveNewGoalPages === 0
                    ? t('onboarding.goalRevisionOnly')
                    : t('onboarding.khatmaTimeTitle')
                }
                heroDuration={
                  effectiveNewGoalPages === 0
                    ? t('onboarding.khatmaConsolidateTitle')
                    : (formattedKhatmaDuration ?? t('onboarding.all30Selected'))
                }
                paceBadge={t('onboarding.pagesPerDayShort', {
                  count: effectiveNewGoalPages === 0.5 ? '½' : effectiveNewGoalPages,
                })}
                memorizedPages={memorizedPagesCount}
                dailyNewPages={effectiveNewGoalPages}
                footerLeft={
                  effectiveNewGoalPages === 0
                    ? t('onboarding.khatmaConsolidateSub')
                    : t('onboarding.khatmaRemainingMeta', { pages: remainingKhatmaPages })
                }
                footerRight={
                  effectiveNewGoalPages === 0
                    ? ''
                    : t('onboarding.monthlyEstimate', {
                        pages: Math.round(effectiveNewGoalPages * 30),
                      })
                }
              />

              <View style={styles.tileGrid}>
                {NEW_GOAL_PRESETS.map((opt) => {
                  const active = newPreset === opt.id;
                  return (
                    <Pressable
                      key={String(opt.id)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        setNewPreset(opt.id);
                      }}
                      style={({ pressed }) => [
                        styles.paceTile,
                        {
                          backgroundColor: active ? tok.roseVeil : tok.surfaceChrome,
                          borderColor: active ? tok.brandPrimary : tok.hairline,
                        },
                        pressed && !active && { opacity: 0.84 },
                      ]}
                    >
                      <View style={styles.paceTileHeader}>
                        {opt.heroNum ? (
                          <Text
                            style={[
                              styles.paceHeroNumber,
                              { color: active ? tok.brandPrimary : tok.mushafInk },
                            ]}
                          >
                            {opt.heroNum}
                          </Text>
                        ) : (
                          <View
                            style={[
                              styles.customIconWrap,
                              {
                                backgroundColor: active ? tok.brandPrimary : tok.surfaceElevated,
                              },
                            ]}
                          >
                            <SlidersHorizontal
                              size={17}
                              strokeWidth={2}
                              color={active ? tok.onBrand : tok.accentText}
                            />
                          </View>
                        )}
                        <View
                          style={[
                            styles.checkCircleSmall,
                            {
                              backgroundColor: active ? tok.brandPrimary : 'transparent',
                              borderColor: active ? tok.brandPrimary : tok.borderStrong,
                            },
                          ]}
                        >
                          {active && <Check size={11} strokeWidth={2.8} color={tok.onBrand} />}
                        </View>
                      </View>

                      <View style={styles.paceTileBody}>
                        <Text
                          style={[
                            styles.paceTileTitle,
                            { color: active ? tok.accentText : tok.mushafInk, textAlign },
                          ]}
                        >
                          {t(opt.labelKey)}
                        </Text>
                        <Text
                          style={[styles.paceTileSub, { color: tok.textMuted, textAlign }]}
                          numberOfLines={2}
                        >
                          {t(opt.subKey)}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>

              {/* Unlimited Custom New Memorization Selector (2, 3, 5, 10, 20+ up to 40 pages/day) */}
              {newPreset === 'custom' && (
                <View
                  style={[
                    styles.customStepperCard,
                    { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
                  ]}
                >
                  <Text style={[styles.customLabel, { color: tok.textMuted }]}>
                    {t('onboarding.newPagesPerDayLabel')}
                  </Text>

                  <View style={styles.milestoneChipsRow}>
                    {CUSTOM_NEW_PAGE_CHIPS.map((pagesVal) => {
                      const chosen = effectiveNewGoalPages === pagesVal;
                      return (
                        <Pressable
                          key={pagesVal}
                          onPress={() => {
                            triggerRatilHaptic('selection');
                            setCustomNewPagesText(String(pagesVal));
                          }}
                          style={[
                            styles.milestoneChip,
                            {
                              backgroundColor: chosen ? tok.brandPrimary : tok.surfaceElevated,
                              borderColor: chosen ? tok.brandPrimary : tok.hairline,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.milestoneChipText,
                              { color: chosen ? tok.onBrand : tok.textSecondary },
                            ]}
                          >
                            {pagesVal}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <View style={styles.stepperControls}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="-1"
                      onPress={() => nudgeCustomNewPages(-1)}
                      style={({ pressed }) => [
                        styles.stepperBtn,
                        { backgroundColor: tok.surfaceElevated, borderColor: tok.hairline },
                        pressed && { opacity: 0.72 },
                      ]}
                    >
                      <Minus size={18} strokeWidth={2} color={tok.mushafInk} />
                    </Pressable>

                    <TextInput
                      value={customNewPagesText}
                      onChangeText={(txt) => setCustomNewPagesText(normalizeDigits(txt).slice(0, 2))}
                      keyboardType="number-pad"
                      maxLength={2}
                      selectTextOnFocus
                      style={[
                        styles.stepperInput,
                        {
                          color: tok.mushafInk,
                          borderColor: tok.hairline,
                          backgroundColor: tok.mushafPaper,
                        },
                      ]}
                    />

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="+1"
                      onPress={() => nudgeCustomNewPages(1)}
                      style={({ pressed }) => [
                        styles.stepperBtn,
                        { backgroundColor: tok.surfaceElevated, borderColor: tok.hairline },
                        pressed && { opacity: 0.72 },
                      ]}
                    >
                      <Plus size={18} strokeWidth={2} color={tok.mushafInk} />
                    </Pressable>
                  </View>
                </View>
              )}
            </View>
          )}

          {/* STEP 3: Dual-ring Revision Orbit + Slider & Preset Grid */}
          {step === 3 && (
            <View style={styles.sectionStack}>
              <View
                style={[
                  styles.visualStageCard,
                  { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
                ]}
              >
                <MurajaahOrbitStage
                  tok={tok}
                  revisionPages={effectiveRevisionPages}
                  pagesUnitLabel={t('common.pages')}
                  cycleHeadline={
                    cycleDays === 1
                      ? t('onboarding.cycleDailyComplete')
                      : t('onboarding.cycleEveryDays', { days: cycleDays })
                  }
                  cycleSubline={
                    journeyLevel === 'starting'
                      ? t('onboarding.cyclePoolStarterLabel')
                      : t('onboarding.cyclePoolLabel', { pages: memorizedPoolPages })
                  }
                />

                <View style={styles.scrubberSection}>
                  <View
                    ref={revTrackRef}
                    onLayout={(e) => {
                      const w = e.nativeEvent.layout.width;
                      if (Number.isFinite(w) && w > 20) {
                        revMetricsRef.current.width = w;
                      }
                      measureBoxWindow(revTrackRef, revMetricsRef);
                    }}
                    style={[
                      styles.revSliderTrack,
                      {
                        backgroundColor: tok.surfaceElevated,
                        borderColor: tok.hairline,
                        flexDirection: isRTL ? 'row-reverse' : 'row',
                      },
                    ]}
                    {...revSliderPanResponder.panHandlers}
                  >
                    <View
                      pointerEvents="none"
                      style={[
                        styles.revSliderFill,
                        {
                          width: `${Math.max(6, Math.min(97, sliderFillPct))}%`,
                          backgroundColor: tok.brandPrimary,
                        },
                      ]}
                    />
                    <View
                      pointerEvents="none"
                      style={[
                        styles.revSliderThumb,
                        { backgroundColor: tok.brandGold, borderColor: tok.onBrand },
                      ]}
                    />
                  </View>

                  <View style={styles.scrubberScaleRow}>
                    {orderedRevMarks.map((mark) => (
                      <Text
                        key={mark}
                        style={[
                          styles.scrubberScaleLabel,
                          {
                            color:
                              effectiveRevisionPages === mark ? tok.accentText : tok.textMuted,
                            fontFamily:
                              effectiveRevisionPages === mark
                                ? FONT_FAMILIES.monoMedium
                                : FONT_FAMILIES.monoRegular,
                          },
                        ]}
                      >
                        {t('onboarding.pagesPerDayShort', { count: mark })}
                      </Text>
                    ))}
                  </View>

                  <Text style={[styles.dragHintText, { color: tok.textMuted }]}>
                    {t('onboarding.revDragHint')}
                  </Text>
                </View>
              </View>

              <View style={styles.tileGrid}>
                {REVISION_PRESETS.map((preset) => {
                  const active = revPreset === preset.id;
                  return (
                    <Pressable
                      key={String(preset.id)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      onPress={() => {
                        triggerRatilHaptic('selection');
                        setRevPreset(preset.id);
                      }}
                      style={({ pressed }) => [
                        styles.paceTile,
                        {
                          backgroundColor: active ? tok.roseVeil : tok.surfaceChrome,
                          borderColor: active ? tok.brandPrimary : tok.hairline,
                        },
                        pressed && !active && { opacity: 0.84 },
                      ]}
                    >
                      <View style={styles.paceTileHeader}>
                        {preset.heroNum ? (
                          <Text
                            style={[
                              styles.paceHeroNumber,
                              { color: active ? tok.brandPrimary : tok.mushafInk },
                            ]}
                          >
                            {preset.heroNum}
                          </Text>
                        ) : (
                          <View
                            style={[
                              styles.customIconWrap,
                              {
                                backgroundColor: active ? tok.brandPrimary : tok.surfaceElevated,
                              },
                            ]}
                          >
                            <SlidersHorizontal
                              size={17}
                              strokeWidth={2}
                              color={active ? tok.onBrand : tok.accentText}
                            />
                          </View>
                        )}
                        <View
                          style={[
                            styles.checkCircleSmall,
                            {
                              backgroundColor: active ? tok.brandPrimary : 'transparent',
                              borderColor: active ? tok.brandPrimary : tok.borderStrong,
                            },
                          ]}
                        >
                          {active && <Check size={11} strokeWidth={2.8} color={tok.onBrand} />}
                        </View>
                      </View>

                      <View style={styles.paceTileBody}>
                        <Text
                          style={[
                            styles.paceTileTitle,
                            { color: active ? tok.accentText : tok.mushafInk, textAlign },
                          ]}
                        >
                          {t(preset.labelKey)}
                        </Text>
                        <Text
                          style={[styles.paceTileSub, { color: tok.textMuted, textAlign }]}
                          numberOfLines={2}
                        >
                          {t(preset.subKey)}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>

              {revPreset === 'custom' && (
                <View
                  style={[
                    styles.customStepperCard,
                    { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
                  ]}
                >
                  <Text style={[styles.customLabel, { color: tok.textMuted }]}>
                    {t('onboarding.customPagesLabel')}
                  </Text>
                  <View style={styles.stepperControls}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="-1"
                      onPress={() => nudgeCustomPages(-1)}
                      style={({ pressed }) => [
                        styles.stepperBtn,
                        { backgroundColor: tok.surfaceElevated, borderColor: tok.hairline },
                        pressed && { opacity: 0.72 },
                      ]}
                    >
                      <Minus size={18} strokeWidth={2} color={tok.mushafInk} />
                    </Pressable>

                    <TextInput
                      value={customPagesText}
                      onChangeText={(txt) => setCustomPagesText(normalizeDigits(txt).slice(0, 3))}
                      keyboardType="number-pad"
                      maxLength={3}
                      selectTextOnFocus
                      style={[
                        styles.stepperInput,
                        {
                          color: tok.mushafInk,
                          borderColor: tok.hairline,
                          backgroundColor: tok.mushafPaper,
                        },
                      ]}
                    />

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="+1"
                      onPress={() => nudgeCustomPages(1)}
                      style={({ pressed }) => [
                        styles.stepperBtn,
                        { backgroundColor: tok.surfaceElevated, borderColor: tok.hairline },
                        pressed && { opacity: 0.72 },
                      ]}
                    >
                      <Plus size={18} strokeWidth={2} color={tok.mushafInk} />
                    </Pressable>
                  </View>
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      <View
        style={[
          styles.footer,
          { borderTopColor: tok.hairline, backgroundColor: tok.mushafPaper },
        ]}
      >
        {step < 3 ? (
          <RatilButton
            label={t('common.continue')}
            theme={theme}
            variant="primary"
            onPress={handleNext}
            fullWidth
          />
        ) : (
          <RatilButton
            label={isEditing ? t('onboarding.savePlan') : t('onboarding.startReading')}
            theme={theme}
            variant="primary"
            loading={saving}
            onPress={() => void handleFinish()}
            fullWidth
          />
        )}
      </View>
    </KeyboardAvoidingView>
  );

  if (isEditing) {
    return (
      <Modal
        visible
        animationType="slide"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => onSkip()}
        supportedOrientations={['portrait', 'landscape']}
      >
        {content}
      </Modal>
    );
  }

  return (
    <View style={[styles.firstLaunchOverlay, { backgroundColor: tok.mushafPaper }]}>
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  firstLaunchOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 80,
  },
  root: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 6,
    minHeight: 46,
  },
  topLeftSlot: {
    minWidth: 82,
    alignItems: 'flex-start',
  },
  circleActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  langPillText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    lineHeight: 18,
  },
  crestCluster: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipBtn: {
    minWidth: 82,
    alignItems: 'flex-end',
    paddingVertical: 6,
  },
  skipText: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 13.5,
    lineHeight: 20,
  },
  stepPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  stepCapsules: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepCapsule: {
    height: 5,
    borderRadius: RADII.pill,
  },
  stepCounter: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 11.5,
    lineHeight: 17,
    fontVariant: ['tabular-nums'],
  },
  scroll: {
    flex: 1,
  },
  scrollPad: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 26,
  },
  scrollContent: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: 18,
  },
  headingBlock: {
    gap: 6,
  },
  title: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 28,
    lineHeight: 36,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 14,
    lineHeight: 21,
  },
  sectionStack: {
    gap: 14,
  },
  journeyCardsStack: {
    gap: 10,
    position: 'relative',
    zIndex: 2,
  },
  journeyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
  },
  medallionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  optionTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 15,
    lineHeight: 22,
  },
  optionSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12.5,
    lineHeight: 18,
  },
  checkCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircleSmall: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  visualStageCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 15,
    gap: 12,
  },
  juzAtlasCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 15,
    gap: 14,
  },
  heroReadout: {
    alignItems: 'center',
    gap: 8,
    paddingTop: 2,
  },
  heroReadoutTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  heroCountText: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 31,
    lineHeight: 38,
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  surahSpanPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    borderWidth: 1,
    maxWidth: '100%',
  },
  surahSpanText: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 12,
    lineHeight: 18,
    flexShrink: 1,
  },
  scrubberSection: {
    direction: 'ltr',
    gap: 6,
  },
  ribbonTrackOuter: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    padding: 4,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  ribbonSegmentsRow: {
    flex: 1,
    flexDirection: 'row',
    gap: 2,
  },
  ribbonSegment: {
    flex: 1,
    height: '100%',
    borderRadius: 3,
    overflow: 'hidden',
    justifyContent: 'flex-start',
  },
  ribbonGoldCap: {
    height: 3,
    width: '100%',
  },
  scrubberScaleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  scrubberScaleLabel: {
    fontSize: 10.5,
    lineHeight: 15,
  },
  dragHintText: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 11.5,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 2,
  },
  milestoneChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    justifyContent: 'center',
  },
  milestoneChip: {
    minWidth: 42,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
  },
  milestoneChipText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  rangeSteppersRow: {
    flexDirection: 'row',
    gap: 10,
  },
  endpointStepperBox: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 8,
    alignItems: 'center',
  },
  endpointLabel: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 11.5,
    lineHeight: 17,
  },
  endpointControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  miniStepperBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  endpointValue: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 22,
    lineHeight: 28,
    minWidth: 28,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  revSliderTrack: {
    height: 22,
    borderRadius: RADII.pill,
    borderWidth: 1,
    padding: 3,
    alignItems: 'center',
    overflow: 'hidden',
  },
  revSliderFill: {
    height: '100%',
    borderRadius: RADII.pill,
  },
  revSliderThumb: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.5,
    marginHorizontal: -7,
  },
  tileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  paceTile: {
    width: '48.4%',
    flexGrow: 1,
    minHeight: 124,
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    justifyContent: 'space-between',
    gap: 10,
  },
  paceTileHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  paceHeroNumber: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  customIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paceTileBody: {
    gap: 3,
  },
  paceTileTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 15,
    lineHeight: 22,
  },
  paceTileSub: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
    lineHeight: 18,
  },
  customStepperCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
    alignItems: 'center',
  },
  customLabel: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 13,
    lineHeight: 19,
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  stepperBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperInput: {
    minWidth: 78,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    textAlign: 'center',
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 22,
    fontVariant: ['tabular-nums'],
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
