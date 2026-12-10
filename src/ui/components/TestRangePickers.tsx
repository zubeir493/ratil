import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
} from 'react-native';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';
import { TOTAL_MUSHAF_PAGES, getPageMeta } from '@/data/mushafRepository';
import { useI18n } from '@/i18n/useI18n';
import { triggerRatilHaptic } from '@/theme/motion';
import { FONT_FAMILIES, RADII, getRatilTokens, type ThemePalette } from '@/theme/tokens';
import {
  JUZ_WHEEL_TOTAL,
  applyRangeSliderDrag,
  buildJuzWheelArcGeometry,
  getJuzFromRingTouch,
  getJuzMetaSummary,
  getPageSpanMetaSummary,
  selectRangeSliderDragMode,
  type RangeSliderDragMode,
} from './testRangeMath';

const ALL_JUZ_NUMBERS = Array.from({ length: JUZ_WHEEL_TOTAL }, (_, idx) => idx + 1);

const DIAL_SIZE = 276;
const DIAL_CENTER = DIAL_SIZE / 2;
const RING_INNER_RADIUS = 78;
const RING_OUTER_RADIUS = 130;
const RING_LABEL_RADIUS = 104;
const RING_INNER_HIT = 64;
const RING_OUTER_HIT = 142;
const THUMB_SIZE = 20;

export interface TestJuzWheelPickerProps {
  theme: ThemePalette;
  selectedJuz: number;
  currentPage: number;
  onSelectJuz: (juz: number) => void;
  onInteractionLockChange?: (locked: boolean) => void;
}

export function TestJuzWheelPicker({
  theme,
  selectedJuz,
  currentPage,
  onSelectJuz,
  onInteractionLockChange,
}: TestJuzWheelPickerProps) {
  const tok = getRatilTokens(theme);
  const { textAlign, t, formatSurahName } = useI18n();
  const [previewJuz, setPreviewJuz] = useState(selectedJuz);
  const activeDragRef = useRef(false);
  const lastTrackedJuzRef = useRef(selectedJuz);

  useEffect(() => {
    if (!activeDragRef.current) {
      setPreviewJuz(selectedJuz);
      lastTrackedJuzRef.current = selectedJuz;
    }
  }, [selectedJuz]);

  useEffect(() => {
    return () => {
      onInteractionLockChange?.(false);
    };
  }, [onInteractionLockChange]);

  const currentPageJuz = getPageMeta(currentPage).juz;
  const activeJuz = activeDragRef.current ? previewJuz : selectedJuz;
  const summary = useMemo(() => getJuzMetaSummary(activeJuz), [activeJuz]);

  const wheelArcs = useMemo(
    () =>
      ALL_JUZ_NUMBERS.map((juz) => ({
        juz,
        ...buildJuzWheelArcGeometry({
          juz,
          cx: DIAL_CENTER,
          cy: DIAL_CENTER,
          innerRadius: RING_INNER_RADIUS,
          outerRadius: RING_OUTER_RADIUS,
          labelRadius: RING_LABEL_RADIUS,
        }),
      })),
    []
  );

  const surahSpanText = useMemo(() => {
    const first = formatSurahName(summary.firstSurahId);
    const last = formatSurahName(summary.lastSurahId);
    return summary.firstSurahId === summary.lastSurahId ? first : `${first} – ${last}`;
  }, [formatSurahName, summary.firstSurahId, summary.lastSurahId]);

  const pageCountLabel =
    summary.pageCount === 1
      ? t('test.pagesCountOne')
      : t('test.pagesCountMany', { count: summary.pageCount });

  const resolveJuzFromEvent = useCallback((e: GestureResponderEvent): number | null => {
    const { locationX, locationY } = e.nativeEvent;
    return getJuzFromRingTouch(
      locationX - DIAL_CENTER,
      locationY - DIAL_CENTER,
      RING_INNER_HIT,
      RING_OUTER_HIT
    );
  }, []);

  const updateFromTouch = useCallback(
    (e: GestureResponderEvent, commitSelection: boolean) => {
      const hitJuz = resolveJuzFromEvent(e);
      if (!hitJuz) return;
      if (hitJuz !== lastTrackedJuzRef.current) {
        lastTrackedJuzRef.current = hitJuz;
        triggerRatilHaptic('selection');
        setPreviewJuz(hitJuz);
        if (commitSelection) {
          onSelectJuz(hitJuz);
        }
      }
    },
    [onSelectJuz, resolveJuzFromEvent]
  );

  const releaseDrag = useCallback(() => {
    if (!activeDragRef.current) return;
    activeDragRef.current = false;
    onInteractionLockChange?.(false);
    const finalJuz = lastTrackedJuzRef.current;
    if (finalJuz !== selectedJuz) {
      onSelectJuz(finalJuz);
    }
  }, [onInteractionLockChange, onSelectJuz, selectedJuz]);

  return (
    <View style={styles.juzWheelContainer}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${t('common.juzNum', { juz: summary.juz })}, ${surahSpanText}, ${t('common.pagesRange', { from: summary.fromPage, to: summary.toPage })}`}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'increment') {
            triggerRatilHaptic('selection');
            onSelectJuz(Math.min(JUZ_WHEEL_TOTAL, selectedJuz + 1));
          } else if (event.nativeEvent.actionName === 'decrement') {
            triggerRatilHaptic('selection');
            onSelectJuz(Math.max(1, selectedJuz - 1));
          }
        }}
        onStartShouldSetResponder={(e) => resolveJuzFromEvent(e) !== null}
        onMoveShouldSetResponder={() => activeDragRef.current}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          const hitJuz = resolveJuzFromEvent(e);
          if (!hitJuz) return;
          activeDragRef.current = true;
          onInteractionLockChange?.(true);
          updateFromTouch(e, true);
        }}
        onResponderMove={(e) => {
          updateFromTouch(e, true);
        }}
        onResponderRelease={releaseDrag}
        onResponderTerminate={releaseDrag}
        style={styles.juzDialBox}
      >
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width={DIAL_SIZE} height={DIAL_SIZE} viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`}>
            <Circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={RING_OUTER_RADIUS + 2}
              fill="none"
              stroke={tok.hairline}
              strokeWidth={1}
            />
            <G>
              {wheelArcs.map(({ juz, path, labelX, labelY }) => {
                const isSelected = juz === summary.juz;
                const isCurrentMushaf = juz === currentPageJuz && !isSelected;
                const isFiveMark = juz % 5 === 0;
                const fillColor = isSelected
                  ? tok.brandPrimary
                  : isCurrentMushaf
                    ? tok.goldTintBg
                    : isFiveMark
                      ? tok.surfaceElevated
                      : tok.mushafPaper;
                const strokeColor = isSelected
                  ? tok.brandGold
                  : isCurrentMushaf
                    ? tok.goldTintBorder
                    : tok.hairline;
                const textColor = isSelected
                  ? tok.onBrand
                  : isCurrentMushaf
                    ? tok.brandGoldText
                    : isFiveMark
                      ? tok.mushafInk
                      : tok.textSecondary;

                return (
                  <G key={juz}>
                    <Path
                      d={path}
                      fill={fillColor}
                      stroke={strokeColor}
                      strokeWidth={isSelected ? 1.5 : 0.9}
                    />
                    <SvgText
                      x={labelX}
                      y={labelY + 3.5}
                      textAnchor="middle"
                      fontSize={isSelected ? 11.5 : 10}
                      fontWeight={isSelected || isFiveMark ? '700' : '500'}
                      fill={textColor}
                    >
                      {String(juz)}
                    </SvgText>
                  </G>
                );
              })}
            </G>
            <Circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={RING_INNER_RADIUS - 5}
              fill={tok.mushafPaper}
              stroke={tok.goldTintBorder}
              strokeWidth={1.25}
            />
          </Svg>

          <View style={styles.juzCenterMedallion}>
            <Text style={[styles.juzCenterEyebrow, { color: tok.accentText }]}>
              {t('test.scopeJuz')}
            </Text>
            <Text style={[styles.juzCenterNumber, { color: tok.mushafInk }]}>
              {summary.juz}
            </Text>
            <Text
              numberOfLines={2}
              style={[styles.juzCenterSurahs, { color: tok.textSecondary }]}
            >
              {surahSpanText}
            </Text>
            <Text numberOfLines={1} style={[styles.juzCenterPages, { color: tok.textMuted }]}>
              {t('common.pagesRange', { from: summary.fromPage, to: summary.toPage })}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.juzFooterBar}>
        <View
          style={[
            styles.juzCountPill,
            { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
          ]}
        >
          <Text style={[styles.juzCountText, { color: tok.textSecondary, textAlign }]}>
            {pageCountLabel}
          </Text>
        </View>
        {currentPageJuz !== summary.juz && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              triggerRatilHaptic('selection');
              onSelectJuz(currentPageJuz);
            }}
            style={({ pressed }) => [
              styles.quickShortcutChip,
              { backgroundColor: tok.roseVeil, borderColor: tok.roseVeilBorder },
              pressed && { opacity: 0.78 },
            ]}
          >
            <Text style={[styles.quickShortcutText, { color: tok.accentText }]}>
              {t('test.useCurrentJuz', { juz: currentPageJuz })}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

export interface TestPageRangePickerProps {
  theme: ThemePalette;
  fromPage: number;
  toPage: number;
  onChangeBounds: (fromPage: number, toPage: number) => void;
  onInteractionLockChange?: (locked: boolean) => void;
}

export function TestPageRangePicker({
  theme,
  fromPage,
  toPage,
  onChangeBounds,
  onInteractionLockChange,
}: TestPageRangePickerProps) {
  const tok = getRatilTokens(theme);
  const { isRTL, dirStyle, textAlign, t, formatSurahName } = useI18n();

  const [trackWidth, setTrackWidth] = useState(0);
  const [liveFrom, setLiveFrom] = useState(fromPage);
  const [liveTo, setLiveTo] = useState(toPage);

  const dragModeRef = useRef<RangeSliderDragMode>('to');
  const dragAnchorRef = useRef<{ fromPage: number; toPage: number }>({ fromPage, toPage });
  const dragActiveRef = useRef(false);
  const lastDragKeyRef = useRef('');

  useEffect(() => {
    if (!dragActiveRef.current) {
      setLiveFrom(fromPage);
      setLiveTo(toPage);
    }
  }, [fromPage, toPage]);

  useEffect(() => {
    return () => {
      onInteractionLockChange?.(false);
    };
  }, [onInteractionLockChange]);

  const lowPage = Math.min(liveFrom, liveTo);
  const highPage = Math.max(liveFrom, liveTo);
  const summary = useMemo(
    () => getPageSpanMetaSummary(lowPage, highPage),
    [lowPage, highPage]
  );

  const fromSurahName = useMemo(() => {
    const meta = getPageMeta(summary.fromPage);
    return formatSurahName(meta.surahs[0] ?? 1);
  }, [formatSurahName, summary.fromPage]);

  const toSurahName = useMemo(() => {
    const meta = getPageMeta(summary.toPage);
    return formatSurahName(meta.surahs[meta.surahs.length - 1] ?? meta.surahs[0] ?? 1);
  }, [formatSurahName, summary.toPage]);

  const surahSpanLabel =
    summary.firstSurahId === summary.lastSurahId
      ? formatSurahName(summary.firstSurahId)
      : `${formatSurahName(summary.firstSurahId)} – ${formatSurahName(summary.lastSurahId)}`;

  const pageCountLabel =
    summary.pageCount === 1
      ? t('test.pagesCountOne')
      : t('test.pagesCountMany', { count: summary.pageCount });

  const fractionFromEvent = useCallback(
    (e: GestureResponderEvent) => {
      if (trackWidth <= 0) return 0;
      const usable = Math.max(1, trackWidth - THUMB_SIZE);
      return Math.max(0, Math.min(1, (e.nativeEvent.locationX - THUMB_SIZE / 2) / usable));
    },
    [trackWidth]
  );

  const handleSliderTouch = useCallback(
    (e: GestureResponderEvent, commit: boolean) => {
      if (trackWidth <= 0) return;
      const frac = fractionFromEvent(e);
      const next = applyRangeSliderDrag(
        dragModeRef.current,
        frac,
        dragAnchorRef.current.fromPage,
        dragAnchorRef.current.toPage,
        isRTL
      );
      const key = `${next.fromPage}-${next.toPage}`;
      if (key !== lastDragKeyRef.current) {
        lastDragKeyRef.current = key;
        triggerRatilHaptic('selection');
        setLiveFrom(next.fromPage);
        setLiveTo(next.toPage);
      }
      if (commit) {
        onChangeBounds(next.fromPage, next.toPage);
      }
    },
    [fractionFromEvent, isRTL, onChangeBounds, trackWidth]
  );

  const usableTrack = Math.max(0, trackWidth - THUMB_SIZE);
  const startFrac = (summary.fromPage - 1) / (TOTAL_MUSHAF_PAGES - 1);
  const endFrac = (summary.toPage - 1) / (TOTAL_MUSHAF_PAGES - 1);
  const rawLeftPx = (isRTL ? 1 - endFrac : startFrac) * usableTrack;
  const rawRightPx = (isRTL ? 1 - startFrac : endFrac) * usableTrack;
  const fromThumbX = (isRTL ? 1 - startFrac : startFrac) * usableTrack;
  const toThumbX = (isRTL ? 1 - endFrac : endFrac) * usableTrack;

  return (
    <View>
      {/* Minimal Range Overview + Visual Slider */}
      <View style={styles.rangeVisualBlock}>
        <View style={styles.rangeSummaryRow}>
          <View style={styles.rangeSummaryMain}>
            <Text style={[styles.rangeTitle, { color: tok.mushafInk, textAlign }]}>
              {summary.fromPage === summary.toPage
                ? t('common.pageNum', { page: summary.fromPage })
                : t('common.pagesRange', { from: summary.fromPage, to: summary.toPage })}
            </Text>
            <Text numberOfLines={1} style={[styles.rangeSubtitle, { color: tok.textMuted, textAlign }]}>
              {surahSpanLabel}
            </Text>
          </View>
          <Text style={[styles.rangeCountText, { color: tok.accentText }]}>
            {pageCountLabel}
          </Text>
        </View>

        <View style={styles.sliderWrap}>
          <View
            onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            onResponderGrant={(e) => {
              dragActiveRef.current = true;
              onInteractionLockChange?.(true);
              const frac = fractionFromEvent(e);
              dragAnchorRef.current = { fromPage, toPage };
              dragModeRef.current = selectRangeSliderDragMode(frac, fromPage, toPage, isRTL);
              handleSliderTouch(e, false);
            }}
            onResponderMove={(e) => handleSliderTouch(e, false)}
            onResponderRelease={(e) => {
              dragActiveRef.current = false;
              onInteractionLockChange?.(false);
              handleSliderTouch(e, true);
            }}
            onResponderTerminate={() => {
              dragActiveRef.current = false;
              onInteractionLockChange?.(false);
            }}
            style={styles.sliderTouchArea}
          >
            <View
              pointerEvents="none"
              style={[
                styles.sliderRail,
                { backgroundColor: tok.mushafPaper, borderColor: tok.hairline },
              ]}
            >
              {trackWidth > 0 && (
                <View
                  style={[
                    styles.sliderActiveRail,
                    {
                      left: rawLeftPx,
                      width: Math.max(4, rawRightPx - rawLeftPx),
                      backgroundColor: tok.brandPrimary,
                    },
                  ]}
                />
              )}
            </View>

            {trackWidth > 0 && (
              <>
                <View
                  pointerEvents="none"
                  style={[
                    styles.sliderThumb,
                    {
                      left: fromThumbX,
                      backgroundColor: tok.mushafPaper,
                      borderColor: tok.brandPrimary,
                    },
                  ]}
                />
                <View
                  pointerEvents="none"
                  style={[
                    styles.sliderThumb,
                    {
                      left: toThumbX,
                      backgroundColor: tok.mushafPaper,
                      borderColor: tok.brandPrimary,
                    },
                  ]}
                />
              </>
            )}
          </View>
          <View style={[styles.sliderScaleRow, dirStyle]}>
            <Text style={[styles.sliderScaleText, { color: tok.textMuted }]}>1</Text>
            <Text style={[styles.sliderScaleText, { color: tok.textMuted }]}>604</Text>
          </View>
        </View>
      </View>

      <View style={[styles.rowHairline, { backgroundColor: tok.hairline }]} />

      <View style={styles.rowItem}>
        <Text style={[styles.rowLabel, { color: tok.mushafInk, textAlign }]}>
          {t('targetRange.from')}
        </Text>
        <Text numberOfLines={1} style={[styles.rowValue, { color: tok.textMuted }]}>
          {summary.fromPage} · {fromSurahName}
        </Text>
      </View>

      <View style={[styles.rowHairline, { backgroundColor: tok.hairline }]} />

      <View style={styles.rowItem}>
        <Text style={[styles.rowLabel, { color: tok.mushafInk, textAlign }]}>
          {t('targetRange.to')}
        </Text>
        <Text numberOfLines={1} style={[styles.rowValue, { color: tok.textMuted }]}>
          {summary.toPage} · {toSurahName}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  juzWheelContainer: {
    paddingTop: 14,
    paddingBottom: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    gap: 10,
  },
  juzDialBox: {
    width: DIAL_SIZE,
    height: DIAL_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  juzCenterMedallion: {
    position: 'absolute',
    left: DIAL_CENTER - 64,
    right: DIAL_CENTER - 64,
    top: DIAL_CENTER - 64,
    bottom: DIAL_CENTER - 64,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    gap: 1,
  },
  juzCenterEyebrow: {
    fontFamily: FONT_FAMILIES.uiBold,
    fontSize: 10.5,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  juzCenterNumber: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 32,
    lineHeight: 36,
    fontVariant: ['tabular-nums'],
  },
  juzCenterSurahs: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11,
    lineHeight: 14,
    textAlign: 'center',
  },
  juzCenterPages: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 10.5,
    lineHeight: 14,
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  juzFooterBar: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  juzCountPill: {
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  juzCountText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  quickShortcutChip: {
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  quickShortcutText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
  },
  rangeVisualBlock: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 10,
    gap: 10,
  },
  rangeSummaryRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 10,
  },
  rangeSummaryMain: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rangeTitle: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  rangeSubtitle: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
  },
  rangeCountText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  sliderWrap: {
    gap: 2,
  },
  sliderTouchArea: {
    height: 32,
    justifyContent: 'center',
    position: 'relative',
  },
  sliderRail: {
    height: 6,
    marginHorizontal: THUMB_SIZE / 2,
    borderRadius: 3,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  sliderActiveRail: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderRadius: 3,
  },
  sliderThumb: {
    position: 'absolute',
    top: (32 - THUMB_SIZE) / 2,
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    borderWidth: 2.5,
    elevation: 2,
  },
  sliderScaleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: THUMB_SIZE / 2 - 2,
  },
  sliderScaleText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 10.5,
    fontVariant: ['tabular-nums'],
  },
  rowHairline: {
    height: StyleSheet.hairlineWidth,
    marginStart: 14,
  },
  rowItem: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  rowLabel: {
    fontFamily: FONT_FAMILIES.uiMedium,
    fontSize: 14.5,
  },
  rowValue: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 14,
    flexShrink: 1,
    fontVariant: ['tabular-nums'],
  },
});
