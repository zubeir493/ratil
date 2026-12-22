import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import { TOTAL_MUSHAF_PAGES } from '@/data/mushafRepository';
import { useReducedMotion } from '@/ui/useReducedMotion';

interface MushafPagerProps {
  page: number;
  destination: number | null;
  retry: { page: number; count: number } | null;
  width: number;
  height: number;
  backgroundColor: string;
  onRequestPage: (page: number) => void;
  onPageChange: (page: number) => void;
  onPageFailure: (page: number) => void;
  renderPage: (page: number, onPaint: (ready: boolean) => void) => ReactNode;
}

export function computeMushafWindowPages(
  page: number,
  destination: number | null
): number[] {
  const unique = new Set<number>();
  for (const candidate of [page - 1, page, page + 1, destination]) {
    if (
      candidate !== null &&
      Number.isInteger(candidate) &&
      candidate >= 1 &&
      candidate <= TOTAL_MUSHAF_PAGES
    ) {
      unique.add(candidate);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

export function getPagerPaneKey(
  item: number,
  retry: { page: number; count: number } | null
): string | number {
  return retry?.page === item ? `${item}:${retry.count}` : item;
}

const PAGER_SPRING_CONFIG = {
  stiffness: 320,
  damping: 32,
  mass: 1,
  overshootClamping: true,
  restDisplacementThreshold: 2,
  restSpeedThreshold: 12,
  useNativeDriver: true,
} as const;

export const MushafPager = React.memo(function MushafPager({
  page, destination, retry, width, height, backgroundColor, onRequestPage, onPageChange, onPageFailure, renderPage,
}: MushafPagerProps) {
  const offset = useRef(new Animated.Value((page - 1) * width)).current;
  const ready = useRef(new Set<number>()).current;
  const [paintVersion, setPaintVersion] = useState(0);
  const motion = useRef<Animated.CompositeAnimation | null>(null);
  const dragging = useRef(false);
  const releaseVx = useRef(0);
  const dragBasePage = useRef(page);
  const committing = useRef<{ from: number; to: number } | null>(null);
  const [warmForcedPage, setWarmForcedPage] = useState<number | null>(null);
  const reduced = useReducedMotion();
  const live = useRef({ page, destination, width, onRequestPage, onPageChange, reduced });
  useLayoutEffect(() => {
    live.current = { page, destination, width, onRequestPage, onPageChange, reduced };
  }, [page, destination, width, onRequestPage, onPageChange, reduced]);

  // A change in viewport width changes the pixel origin of every page.
  useLayoutEffect(() => {
    motion.current?.stop();
    motion.current = null;
    dragging.current = false;
    releaseVx.current = 0;
    committing.current = null;
    dragBasePage.current = live.current.page;
    offset.setValue((live.current.page - 1) * width);
    return () => motion.current?.stop();
  }, [offset, width]);

  useEffect(() => {
    if (destination === null || destination === page) {
      const justCommittedToPage = committing.current?.to === page;
      committing.current = null;
      if (warmForcedPage !== null) setWarmForcedPage(null);
      if (!dragging.current && !justCommittedToPage) {
        motion.current?.stop();
        motion.current = null;
        offset.setValue((page - 1) * width);
      }
      return;
    }
    if (dragging.current) return;
    if (committing.current?.from === page && committing.current?.to === destination) return;

    motion.current?.stop();
    motion.current = null;
    const finish = () => {
      committing.current = { from: page, to: destination };
      offset.setValue((destination - 1) * width);
      onPageChange(destination);
    };

    // For jumps (or reduced motion), swap immediately instead of hanging on off-screen WebView paints.
    if (Math.abs(destination - page) !== 1 || reduced) {
      finish();
      return;
    }

    // Give an adjacent warming WebView briefly to paint, then proceed cleanly so slow paints never lock navigation.
    if (!ready.has(destination) && warmForcedPage !== destination) {
      const target = destination;
      const timer = setTimeout(() => {
        setWarmForcedPage(target);
      }, 90);
      return () => clearTimeout(timer);
    }

    const vxPxPerSec =
      Math.sign(destination - page) === Math.sign(releaseVx.current)
        ? Math.min(3600, Math.abs(releaseVx.current) * 1000) * Math.sign(releaseVx.current)
        : 0;
    releaseVx.current = 0;

    const turn = Animated.spring(offset, {
      toValue: (destination - 1) * width,
      velocity: vxPxPerSec,
      ...PAGER_SPRING_CONFIG,
    });
    motion.current = turn;
    turn.start(({ finished }) => {
      if (motion.current === turn) motion.current = null;
      if (finished) finish();
    });
    return () => {
      if (motion.current === turn) {
        motion.current = null;
        turn.stop();
      }
    };
  }, [destination, offset, onPageChange, page, paintVersion, ready, reduced, warmForcedPage, width]);

  const pan = useMemo(() => {
    const reset = (vx = 0) => {
      const { width: currentWidth, reduced } = live.current;
      const origin = (dragBasePage.current - 1) * currentWidth;
      if (reduced) {
        offset.setValue(origin);
        return;
      }
      const velocityPxPerSec = Math.max(-3200, Math.min(3200, vx * 1000));
      const animation = Animated.spring(offset, {
        toValue: origin,
        velocity: velocityPxPerSec,
        ...PAGER_SPRING_CONFIG,
      });
      motion.current = animation;
      animation.start(() => {
        if (motion.current === animation) motion.current = null;
      });
    };

    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, { dx, dy }) =>
        Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy) * 1.15,
      onPanResponderTerminationRequest: () => !dragging.current,
      onPanResponderGrant: () => {
        const { page: currentPage, destination: currentDestination, width: currentWidth, onPageChange } =
          live.current;
        if (
          motion.current !== null &&
          currentDestination !== null &&
          currentDestination !== currentPage
        ) {
          const base = currentDestination;
          motion.current.stop();
          motion.current = null;
          committing.current = { from: currentPage, to: base };
          offset.setValue((base - 1) * currentWidth);
          onPageChange(base);
          dragBasePage.current = base;
        } else {
          motion.current?.stop();
          motion.current = null;
          committing.current = null;
          dragBasePage.current = currentPage;
        }
        releaseVx.current = 0;
        dragging.current = true;
      },
      onPanResponderMove: (_, { dx }) => {
        if (!dragging.current) return;
        const { width: currentWidth, reduced } = live.current;
        const base = dragBasePage.current;
        const effectiveDx = Math.abs(dx) > 6 ? dx - Math.sign(dx) * 6 : 0;
        const candidate = base + Math.sign(effectiveDx);
        const canSlide =
          !reduced && effectiveDx !== 0 && candidate >= 1 && candidate <= TOTAL_MUSHAF_PAGES;
        const travel = canSlide
          ? Math.min(currentWidth, Math.abs(effectiveDx)) * Math.sign(effectiveDx)
          : 0;
        offset.setValue((base - 1) * currentWidth + travel);
      },
      onPanResponderRelease: (_, { dx, vx }) => {
        dragging.current = false;
        const { destination, width: currentWidth, onRequestPage } = live.current;
        const base = dragBasePage.current;
        const effectiveDx = Math.abs(dx) > 6 ? dx - Math.sign(dx) * 6 : 0;
        const candidate = base + Math.sign(effectiveDx);
        const turns =
          Math.abs(effectiveDx) >= currentWidth * 0.2 ||
          (Math.abs(effectiveDx) > 20 &&
            Math.abs(vx) > 0.34 &&
            Math.sign(effectiveDx) === Math.sign(vx));
        if (turns && candidate >= 1 && candidate <= TOTAL_MUSHAF_PAGES) {
          releaseVx.current = vx;
          if (destination === candidate) {
            setPaintVersion((version) => version + 1);
          }
          onRequestPage(candidate);
        } else {
          releaseVx.current = 0;
          if (destination !== null) {
            onRequestPage(base);
          }
          reset(vx);
        }
      },
      onPanResponderTerminate: () => {
        dragging.current = false;
        releaseVx.current = 0;
        reset(0);
      },
    });
  }, [offset, ready]);

  const windowPages = useMemo(
    () => computeMushafWindowPages(page, destination),
    [page, destination]
  );

  const reportPaint = useCallback((paintedPage: number, painted: boolean) => {
    if (painted) {
      ready.add(paintedPage);
      // The active transition only depends on the destination's readiness.
      if (live.current.destination === paintedPage) setPaintVersion((version) => version + 1);
    } else {
      ready.delete(paintedPage);
    }
  }, [ready]);
  const failPage = useCallback((failedPage: number) => {
    motion.current?.stop();
    offset.setValue((live.current.page - 1) * live.current.width);
    onPageFailure(failedPage);
  }, [offset, onPageFailure]);

  return (
    <View style={styles.viewport} collapsable={false} {...pan.panHandlers}>
      {windowPages.map((item) => (
        <PagerPane
          key={getPagerPaneKey(item, retry)}
          page={item}
          current={item === page}
          requested={item === destination}
          width={width}
          height={height}
          backgroundColor={backgroundColor}
          offset={offset}
          reportPaint={reportPaint}
          onPageFailure={failPage}
          renderPage={renderPage}
        />
      ))}
    </View>
  );
});

type PagerPaneProps = Pick<
  MushafPagerProps, 'page' | 'width' | 'height' | 'backgroundColor' | 'renderPage' | 'onPageFailure'
> & {
  current: boolean;
  requested: boolean;
  offset: Animated.Value;
  reportPaint: (page: number, ready: boolean) => void;
};

function PagerPane({
  page, current, requested, width, height, backgroundColor, offset, reportPaint, onPageFailure, renderPage,
}: PagerPaneProps) {
  const translateX = useMemo(() => Animated.add(offset, -(page - 1) * width), [offset, page, width]);
  const [paintState, setPaintState] = useState<'warming' | 'ready' | 'failed'>('warming');

  const onPaint = useCallback((ready: boolean) => {
    setPaintState(ready ? 'ready' : 'failed');
    reportPaint(page, ready);
  }, [page, reportPaint]);

  useEffect(() => () => reportPaint(page, false), [page, reportPaint]);
  useEffect(() => {
    if (paintState === 'failed' && requested) onPageFailure(page);
  }, [paintState, onPageFailure, page, requested]);

  return (
    <Animated.View
      collapsable={false}
      pointerEvents={current ? 'auto' : 'none'}
      style={[styles.pane, {
        width,
        height,
        backgroundColor,
        zIndex: 0,
        transform: [{ translateX }],
      }]}
    >
      {renderPage(page, onPaint)}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1, overflow: 'hidden', direction: 'ltr' },
  pane: { position: 'absolute', top: 0, left: 0 },
});
