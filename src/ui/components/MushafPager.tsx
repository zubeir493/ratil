import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, View } from 'react-native';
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
  onTapPage?: () => void;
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

export const MushafPager = React.memo(function MushafPager({
  page, destination, retry, width, height, backgroundColor, onRequestPage, onPageChange, onPageFailure, onTapPage, renderPage,
}: MushafPagerProps) {
  const offset = useRef(new Animated.Value((page - 1) * width)).current;
  const ready = useRef(new Set<number>()).current;
  const [paintVersion, setPaintVersion] = useState(0);
  const motion = useRef<Animated.CompositeAnimation | null>(null);
  const dragging = useRef(false);
  const gestureMoved = useRef(false);
  const pressStartMs = useRef(0);
  const committing = useRef<{ from: number; to: number } | null>(null);
  const [warmForcedPage, setWarmForcedPage] = useState<number | null>(null);
  const reduced = useReducedMotion();
  const live = useRef({ page, destination, width, onRequestPage, onTapPage, reduced });
  useLayoutEffect(() => {
    live.current = { page, destination, width, onRequestPage, onTapPage, reduced };
  }, [page, destination, width, onRequestPage, onTapPage, reduced]);

  // A change in viewport width changes the pixel origin of every page.
  useLayoutEffect(() => {
    motion.current?.stop();
    motion.current = null;
    dragging.current = false;
    committing.current = null;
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

    const turn = Animated.timing(offset, {
      toValue: (destination - 1) * width,
      duration: 210,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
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
    const reset = () => {
      const { page, width: currentWidth, reduced } = live.current;
      const origin = (page - 1) * currentWidth;
      if (reduced) {
        offset.setValue(origin);
        return;
      }
      const animation = Animated.timing(offset, {
        toValue: origin, duration: 160, easing: Easing.out(Easing.cubic), useNativeDriver: true,
      });
      motion.current = animation;
      animation.start(() => {
        if (motion.current === animation) motion.current = null;
      });
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: () => Boolean(live.current.onTapPage),
      onMoveShouldSetPanResponderCapture: (_, { dx, dy }) =>
        Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy) * 1.15,
      onPanResponderTerminationRequest: () => !dragging.current,
      onPanResponderGrant: () => {
        motion.current?.stop();
        motion.current = null;
        committing.current = null;
        dragging.current = false;
        gestureMoved.current = false;
        pressStartMs.current = Date.now();
      },
      onPanResponderMove: (_, { dx, dy }) => {
        if (!gestureMoved.current) {
          if (Math.abs(dx) <= 6 && Math.abs(dy) <= 6) return;
          gestureMoved.current = true;
        }
        if (!dragging.current) {
          if (Math.abs(dx) <= 6 || Math.abs(dx) <= Math.abs(dy) * 1.15) return;
          dragging.current = true;
        }
        const { page, width: currentWidth, reduced } = live.current;
        const candidate = page + Math.sign(dx);
        const canSlide = !reduced && candidate >= 1 && candidate <= TOTAL_MUSHAF_PAGES;
        const travel = canSlide
          ? Math.min(currentWidth, Math.abs(dx)) * Math.sign(dx)
          : 0;
        offset.setValue((page - 1) * currentWidth + travel);
      },
      onPanResponderRelease: (_, { dx, dy, vx }) => {
        const wasTap =
          !dragging.current &&
          !gestureMoved.current &&
          Math.abs(dx) < 8 &&
          Math.abs(dy) < 8 &&
          Date.now() - pressStartMs.current < 350;
        dragging.current = false;
        gestureMoved.current = false;
        if (wasTap && live.current.onTapPage) {
          live.current.onTapPage();
          return;
        }
        const { page, destination, width: currentWidth, onRequestPage } = live.current;
        const candidate = page + Math.sign(dx);
        const turns = Math.abs(dx) >= currentWidth * 0.2 ||
          (Math.abs(dx) > 20 && Math.abs(vx) > 0.34 && Math.sign(dx) === Math.sign(vx));
        if (turns && candidate >= 1 && candidate <= TOTAL_MUSHAF_PAGES) {
          if (destination === candidate) {
            setPaintVersion((version) => version + 1);
          }
          onRequestPage(candidate);
        } else {
          if (destination !== null) {
            onRequestPage(page);
          }
          reset();
        }
      },
      onPanResponderTerminate: () => {
        dragging.current = false;
        gestureMoved.current = false;
        reset();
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
