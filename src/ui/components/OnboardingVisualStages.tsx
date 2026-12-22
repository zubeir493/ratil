import React, { useEffect, useId } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  Path,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { useI18n } from '@/i18n/useI18n';
import { FONT_FAMILIES, RADII, type RatilDesignTokens } from '@/theme/tokens';
import { useReducedMotion } from '@/ui/useReducedMotion';

const AnimatedRect = Animated.createAnimatedComponent(Rect);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/* ──────────────────────────────────────────────────────────────────────────────
 * 1A. SacredAscentStage — Minimal Editorial Mihrab Arch + 7 Slender Steps
 * Tall (256px), uncluttered single-stroke pointed Mihrab, quiet apex star,
 * soft radial glow, and 7 slender ascending steps.
 * (Note: Keep existing Step 1B Partial Juz Ribbon Scrubber unchanged.)
 * ────────────────────────────────────────────────────────────────────────────── */
export interface SacredAscentStageProps {
  tok: RatilDesignTokens;
  arabicQuote?: string;
  subtitle: string;
  source: string;
}

function AscentStepBar({
  index,
  tok,
  reduced,
}: {
  index: number;
  tok: RatilDesignTokens;
  reduced: boolean;
}) {
  const phase = useSharedValue(0);
  useEffect(() => {
    if (reduced) {
      phase.value = 0.5;
      return;
    }
    phase.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1950 + index * 160, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 1950 + index * 160, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );
  }, [index, phase, reduced]);

  const width = 132 - index * 15;
  const x = 140 - width / 2;
  const baseY = 228 - index * 21;
  const isTop = index === 6;

  const animatedProps = useAnimatedProps(() => ({
    y: baseY - phase.value * 2.5,
    fillOpacity: isTop
      ? 0.72 + phase.value * 0.28
      : 0.22 + index * 0.1 + phase.value * 0.2,
  }));

  return (
    <AnimatedRect
      x={x}
      width={width}
      height={4.5}
      rx={2.25}
      fill={isTop ? tok.brandGold : tok.brandPrimary}
      animatedProps={animatedProps}
    />
  );
}

export const SacredAscentStage = React.memo(function SacredAscentStage({
  tok,
  arabicQuote = 'اقْرَأْ وَارْتَقِ وَرَتِّلْ',
  subtitle,
  source,
}: SacredAscentStageProps) {
  const reduced = useReducedMotion();
  const { isRTL } = useI18n();
  const haloId = `ratilMihrabHalo_${useId().replace(/:/g, '_')}`;
  const halo = useSharedValue(0);
  const headlineAccent = tok.isDark ? tok.accentText : tok.brandPrimary;

  useEffect(() => {
    if (reduced) {
      halo.value = 0.5;
      return;
    }
    halo.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 2600, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );
  }, [halo, reduced]);

  const haloProps = useAnimatedProps(() => ({
    opacity: 0.55 + halo.value * 0.35,
  }));

  return (
    <View
      pointerEvents="none"
      style={[
        styles.stageCard,
        { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
      ]}
    >
      <View style={styles.centerStack}>
        <Svg width="100%" height={256} viewBox="0 0 280 256" style={styles.ascentSvg}>
          <Defs>
            <RadialGradient id={haloId} cx="50%" cy="28%" r="52%">
              <Stop offset="0%" stopColor={tok.brandGold} stopOpacity={0.22} />
              <Stop offset="60%" stopColor={tok.brandGold} stopOpacity={0.04} />
              <Stop offset="100%" stopColor={tok.brandGold} stopOpacity={0} />
            </RadialGradient>
          </Defs>

          <AnimatedCircle cx={140} cy={74} r={78} fill={`url(#${haloId})`} animatedProps={haloProps} />

          <Path
            d="M52 246 V128 C52 72 96 36 140 16 C184 36 228 72 228 128 V246"
            stroke={tok.brandGold}
            strokeOpacity={0.48}
            strokeWidth={1.25}
            strokeLinecap="round"
            fill="none"
          />

          <G transform="translate(140, 68)">
            <Rect x={-8.5} y={-8.5} width={17} height={17} rx={1} fill={tok.brandGold} />
            <Rect
              x={-8.5}
              y={-8.5}
              width={17}
              height={17}
              rx={1}
              fill={tok.brandGold}
              transform="rotate(45)"
            />
            <Circle cx={0} cy={0} r={4.8} fill={tok.surfaceChrome} stroke={tok.brandGold} strokeWidth={1.15} />
            <Circle cx={0} cy={0} r={2} fill={tok.brandPrimary} />
          </G>

          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <AscentStepBar key={i} index={i} tok={tok} reduced={reduced} />
          ))}
        </Svg>

        <Text style={[styles.hadithAr, { color: headlineAccent }]}>{arabicQuote}</Text>
        <Text
          style={[
            styles.hadithEn,
            isRTL && { fontFamily: FONT_FAMILIES.arabicUiRegular },
            { color: tok.mushafInk },
          ]}
        >
          {subtitle}
        </Text>
        <Text
          style={[
            styles.hadithSource,
            isRTL && { fontFamily: FONT_FAMILIES.arabicUiSemiBold },
            { color: tok.brandGoldText },
          ]}
        >
          {source}
        </Text>
      </View>
    </View>
  );
});

/* ──────────────────────────────────────────────────────────────────────────────
 * 1C. HafizRosetteStage — 30-Juz radial seal for Full Hafiz on Step 1C
 * ────────────────────────────────────────────────────────────────────────────── */
export interface HafizRosetteStageProps {
  tok: RatilDesignTokens;
  caption: string;
  juzLabel?: string;
}

export const HafizRosetteStage = React.memo(function HafizRosetteStage({
  tok,
  caption,
  juzLabel = 'JUZ · 604 PAGES',
}: HafizRosetteStageProps) {
  const reduced = useReducedMotion();
  const { isRTL } = useI18n();
  const spin = useSharedValue(0);
  const headlineAccent = tok.isDark ? tok.accentText : tok.brandPrimary;

  useEffect(() => {
    if (reduced) return;
    spin.value = withRepeat(
      withTiming(360, { duration: 42000, easing: Easing.linear }),
      -1,
      false
    );
  }, [reduced, spin]);

  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value}deg` }],
  }));

  return (
    <View
      pointerEvents="none"
      style={[
        styles.stageCard,
        { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
      ]}
    >
      <View style={styles.centerStack}>
        <View style={styles.rosetteBox}>
          <Animated.View style={[StyleSheet.absoluteFill, spinStyle]}>
            <Svg width={172} height={172} viewBox="0 0 180 180">
              <Circle
                cx={90}
                cy={90}
                r={76}
                stroke={tok.brandGold}
                strokeOpacity={0.38}
                strokeWidth={1.25}
                strokeDasharray="3 5"
                fill="none"
              />
            </Svg>
          </Animated.View>
          <Svg width={172} height={172} viewBox="0 0 180 180">
            {Array.from({ length: 30 }, (_, i) => (
              <Rect
                key={i}
                x={88}
                y={14}
                width={4}
                height={14}
                rx={2}
                fill={tok.brandPrimary}
                transform={`rotate(${i * 12 - 90} 90 90)`}
              />
            ))}
            <Circle
              cx={90}
              cy={90}
              r={52}
              fill={tok.roseVeil}
              stroke={tok.brandGold}
              strokeWidth={1.5}
            />
            <SvgText
              x={90}
              y={88}
              textAnchor="middle"
              fontFamily={FONT_FAMILIES.displaySemiBold}
              fontSize={28}
              fill={headlineAccent}
            >
              30
            </SvgText>
            <SvgText
              x={90}
              y={107}
              textAnchor="middle"
              fontFamily={isRTL ? FONT_FAMILIES.arabicUiSemiBold : FONT_FAMILIES.uiSemiBold}
              fontSize={10.5}
              fill={tok.textMuted}
            >
              {juzLabel}
            </SvgText>
          </Svg>
        </View>
        <Text
          style={[
            styles.hadithEn,
            isRTL && { fontFamily: FONT_FAMILIES.arabicUiRegular },
            { color: tok.mushafInk, marginBottom: 0 },
          ]}
        >
          {caption}
        </Text>
      </View>
    </View>
  );
});

/* ──────────────────────────────────────────────────────────────────────────────
 * 2. KhatmaHorizonStage — 30-Juz curved horizon skyline for Step 2
 * Keeps existing NEW_GOAL_PRESETS (0 · ½ · 1 · Custom) & custom stepper intact.
 * ────────────────────────────────────────────────────────────────────────────── */
export interface KhatmaHorizonStageProps {
  tok: RatilDesignTokens;
  eyebrow: string;
  heroDuration: string;
  paceBadge: string;
  memorizedPages: number;
  dailyNewPages: number;
  footerLeft: string;
  footerRight: string;
}

export const KhatmaHorizonStage = React.memo(function KhatmaHorizonStage({
  tok,
  eyebrow,
  heroDuration,
  paceBadge,
  memorizedPages,
  dailyNewPages,
  footerLeft,
  footerRight,
}: KhatmaHorizonStageProps) {
  const { isRTL, textAlign } = useI18n();
  const isRest = dailyNewPages <= 0;
  const memorizedJuz = Math.floor(memorizedPages / 20);
  const oneMonthJuz = isRest
    ? 0
    : Math.min(30 - memorizedJuz, Math.max(1, Math.round((dailyNewPages * 30) / 20)));
  const headlineAccent = tok.isDark ? tok.accentText : tok.brandPrimary;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.stageCard,
        { backgroundColor: tok.surfaceChrome, borderColor: tok.hairline },
      ]}
    >
      <View style={styles.khatmaTopRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.eyebrowText, { color: tok.textMuted, textAlign }]}>{eyebrow}</Text>
          <Text style={[styles.khatmaHero, { color: headlineAccent, textAlign }]}>
            {heroDuration}
          </Text>
        </View>
        <View
          style={[
            styles.monoPill,
            { backgroundColor: tok.goldTintBg, borderColor: tok.goldTintBorder },
          ]}
        >
          <Text style={[styles.monoPillText, { color: tok.brandGoldText }]}>{paceBadge}</Text>
        </View>
      </View>

      <Svg width="100%" height={90} viewBox="0 0 340 94" style={{ marginVertical: 6 }}>
        {Array.from({ length: 30 }, (_, i) => {
          const x = 10 + i * 10.8;
          const h = 22 + Math.sin((i / 29) * Math.PI) * 28;
          const y = 78 - h;
          const juzIndex = isRTL ? 29 - i : i;
          const fill =
            juzIndex < memorizedJuz
              ? tok.brandGold
              : !isRest && juzIndex < memorizedJuz + oneMonthJuz
                ? tok.brandPrimary
                : tok.surfaceElevated;
          return <Rect key={i} x={x} y={y} width={6.5} height={h} rx={3.2} fill={fill} />;
        })}
        <Line x1={8} y1={86} x2={332} y2={86} stroke={tok.hairline} strokeWidth={1} />
      </Svg>

      <View style={styles.rowBetween}>
        <Text style={[styles.footText, { color: tok.textMuted, textAlign, flexShrink: 1 }]}>
          {footerLeft}
        </Text>
        {footerRight ? (
          <Text style={[styles.footTextBold, { color: tok.brandGoldText }]}>{footerRight}</Text>
        ) : null}
      </View>
    </View>
  );
});

/* ──────────────────────────────────────────────────────────────────────────────
 * 3. MurajaahOrbitStage — Dual-ring 30-Juz tick dial + orbiting gold bead (Step 3)
 * Clean Newsreader headline with no circular RefreshCw arrow icon.
 * ────────────────────────────────────────────────────────────────────────────── */
export interface MurajaahOrbitStageProps {
  tok: RatilDesignTokens;
  revisionPages: number;
  pagesUnitLabel: string;
  cycleHeadline: string;
  cycleSubline: string;
}

export const MurajaahOrbitStage = React.memo(function MurajaahOrbitStage({
  tok,
  revisionPages,
  pagesUnitLabel,
  cycleHeadline,
  cycleSubline,
}: MurajaahOrbitStageProps) {
  const { textAlign } = useI18n();
  const clamped = Math.max(1, Math.min(30, Math.round(revisionPages)));
  const frac = clamped / 30;
  const r = 36;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - frac);
  const angleRad = (frac * 360 - 90) * (Math.PI / 180);
  const bx = 56 + r * Math.cos(angleRad);
  const by = 56 + r * Math.sin(angleRad);
  const intensity =
    clamped >= 20 ? 5 : clamped >= 15 ? 4 : clamped >= 10 ? 3 : clamped >= 5 ? 2 : 1;

  return (
    <View style={styles.orbitRow}>
      <View style={styles.orbitBox}>
        <Svg width={112} height={112} viewBox="0 0 112 112">
          {Array.from({ length: 30 }, (_, i) => (
            <Rect
              key={i}
              x={54.7}
              y={4}
              width={2.6}
              height={7}
              rx={1.3}
              fill={i < clamped ? tok.brandGold : tok.surfaceElevated}
              transform={`rotate(${i * 12 - 90} 56 56)`}
            />
          ))}
          <Circle cx={56} cy={56} r={r} stroke={tok.surfaceElevated} strokeWidth={6.5} fill="none" />
          <AnimatedCircle
            cx={56}
            cy={56}
            r={r}
            stroke={tok.brandPrimary}
            strokeWidth={6.5}
            strokeLinecap="round"
            strokeDasharray={`${circ} ${circ}`}
            strokeDashoffset={dashOffset}
            transform="rotate(-90 56 56)"
            fill="none"
          />
          <Circle
            cx={bx}
            cy={by}
            r={4.5}
            fill={tok.brandGold}
            stroke={tok.surfaceChrome}
            strokeWidth={2}
          />
        </Svg>
        <View style={styles.orbitCenter}>
          <Text style={[styles.orbitNum, { color: tok.mushafInk }]}>{clamped}</Text>
          <Text style={[styles.orbitUnit, { color: tok.textMuted }]}>{pagesUnitLabel}</Text>
        </View>
      </View>

      <View style={styles.orbitMeta}>
        <Text style={[styles.stageSerifTitle, { color: tok.mushafInk, textAlign }]}>
          {cycleHeadline}
        </Text>
        <Text style={[styles.orbitSubline, { color: tok.textMuted, textAlign }]}>
          {cycleSubline}
        </Text>
        <View style={styles.cadenceRow}>
          {[0, 1, 2, 3, 4].map((idx) => (
            <View
              key={idx}
              style={[
                styles.cadenceDot,
                { backgroundColor: idx < intensity ? tok.brandPrimary : tok.surfaceElevated },
              ]}
            />
          ))}
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  stageCard: {
    borderWidth: 1,
    borderRadius: RADII.card,
    padding: 18,
  },
  centerStack: {
    alignItems: 'center',
  },
  ascentSvg: {
    maxWidth: 280,
    marginBottom: 12,
  },
  hadithAr: {
    fontFamily: FONT_FAMILIES.arabicDisplayBold,
    fontSize: 22,
    lineHeight: 32,
    marginBottom: 4,
    textAlign: 'center',
  },
  hadithEn: {
    fontFamily: FONT_FAMILIES.displayRegular,
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    maxWidth: 290,
    marginBottom: 6,
  },
  hadithSource: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stageSerifTitle: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 20,
    lineHeight: 25,
  },
  monoPill: {
    borderWidth: 1,
    borderRadius: RADII.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  monoPillText: {
    fontFamily: FONT_FAMILIES.monoMedium,
    fontSize: 11.5,
  },
  rosetteBox: {
    width: 172,
    height: 172,
    marginBottom: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  khatmaTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  eyebrowText: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 11.5,
    marginBottom: 2,
  },
  khatmaHero: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 27,
    lineHeight: 32,
    fontVariant: ['tabular-nums'],
  },
  footText: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12,
  },
  footTextBold: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 12,
  },
  orbitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  orbitBox: {
    width: 112,
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbitCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbitNum: {
    fontFamily: FONT_FAMILIES.displaySemiBold,
    fontSize: 25,
    lineHeight: 28,
    fontVariant: ['tabular-nums'],
  },
  orbitUnit: {
    fontFamily: FONT_FAMILIES.uiSemiBold,
    fontSize: 10.5,
  },
  orbitMeta: {
    flex: 1,
    gap: 4,
  },
  orbitSubline: {
    fontFamily: FONT_FAMILIES.uiRegular,
    fontSize: 12.5,
    lineHeight: 18,
  },
  cadenceRow: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 4,
  },
  cadenceDot: {
    flex: 1,
    height: 5,
    borderRadius: 99,
  },
});
