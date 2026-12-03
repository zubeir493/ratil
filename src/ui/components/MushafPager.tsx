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
  renderPage: (page: number, onPaint: (ready: boolean) => void) => ReactNode;
}

export const MushafPager = React.memo(function MushafPager({
  page, destination, retry, width, height, backgroundColor, onRequestPage, onPageChange, onPageFailure, renderPage,
}: MushafPagerProps) {
  const offset = useRef(new Animated.Value((page - 1) * width)).current;
  const ready = useRef(new Set<number>()).current;
  const [readyPages, setReadyPages] = useState<Readonly<Record<number, true>>>({});
  const [zPromotedPages, setZPromotedPages] = useState<Readonly<Record<number, true>>>({});
  const promoteTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>()).current;
  const [paintVersion, setPaintVersion] = useState(0);
  const motion = useRef<Animated.CompositeAnimation | null>(null);
  const dragging = useRef(false);
  const committing = useRef<{ from: number; to: number } | null>(null);
  const [warmForcedPage, setWarmForcedPage] = useState<number | null>(null);
  const [settledPage, setSettledPage] = useState(page);
  const settledTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reduced = useReducedMotion();
  const live = useRef({ page, destination, width, onRequestPage, reduced });
  useLayoutEffect(() => {
    live.current = { page, destination, width, onRequestPage, reduced };
  }, [page, destination, width, onRequestPage, reduced]);

  useEffect(() => () => {
    for (const t of promoteTimers.values()) clearTimeout(t);
    promoteTimers.clear();
  }, [promoteTimers]);

  // Defer sliding-window neighbor churn (mounting page+1 / unmounting page-1) briefly
  // after an adjacent turn so Android WebViews never drop layers during commit.
  useEffect(() => {
    if (settledTimer.current) {
      clearTimeout(settledTimer.current);
      settledTimer.current = null;
    }
    if (Math.abs(page - settledPage) !== 1 || reduced) {
      setSettledPage(page);
      return;
    }
    settledTimer.current = setTimeout(() => {
      settledTimer.current = null;
      setSettledPage(page);
    }, 90);
    return () => {
      if (settledTimer.current) {
        clearTimeout(settledTimer.current);
        settledTimer.current = null;
      }
    };
  }, [page, settledPage, reduced]);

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
      }, 240);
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
      onMoveShouldSetPanResponderCapture: (_, { dx, dy }) =>
        Math.abs(dx) > 9 && Math.abs(dx) > Math.abs(dy) * 1.25,
      onPanResponderTerminationRequest: () => true,
      onPanResponderGrant: () => {
        motion.current?.stop();
        motion.current = null;
        committing.current = null;
        dragging.current = true;
      },
      onPanResponderMove: (_, { dx }) => {
        const { page, width: currentWidth, reduced } = live.current;
        const candidate = page + Math.sign(dx);
        const canSlide = !reduced && candidate >= 1 && candidate <= TOTAL_MUSHAF_PAGES;
        const travel = canSlide
          ? Math.min(currentWidth, Math.abs(dx)) * Math.sign(dx)
          : 0;
        offset.setValue((page - 1) * currentWidth + travel);
      },
      onPanResponderRelease: (_, { dx, vx }) => {
        dragging.current = false;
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
        reset();
      },
    });
  }, [offset, ready]);

  // Snap effective window immediately on non-adjacent jumps (contents, search, Follow jump).
  const activeAnchor = Math.abs(page - settledPage) > 1 || reduced ? page : settledPage;
  const windowPages = [
    ...new Set([
      activeAnchor - 1,
      activeAnchor,
      activeAnchor + 1,
      page,
      destination,
    ]),
  ].filter((item): item is number => item !== null && item >= 1 && item <= TOTAL_MUSHAF_PAGES);
  const slotPages: [number | null, number | null, number | null, number | null] = [null, null, null, null];
  for (const item of windowPages) {
    const bucket = item % 3;
    if (slotPages[bucket] === null) {
      slotPages[bucket] = item;
    } else if (item === page || item === destination) {
      slotPages[3] = slotPages[bucket] ?? null;
      slotPages[bucket] = item;
    } else if (slotPages[3] === null) {
      slotPages[3] = item;
    }
  }
  const reportPaint = useCallback((paintedPage: number, painted: boolean) => {
    const existingTimer = promoteTimers.get(paintedPage);
    if (existingTimer) {
      clearTimeout(existingTimer);
      promoteTimers.delete(paintedPage);
    }
    if (painted) {
      ready.add(paintedPage);
      setReadyPages((prev) => (prev[paintedPage] ? prev : { ...prev, [paintedPage]: true }));
      // Wait ~48ms so native Animated attaches the offscreen translateX BEFORE promoting zIndex above 0.
      const timer = setTimeout(() => {
        promoteTimers.delete(paintedPage);
        setZPromotedPages((prev) => (prev[paintedPage] ? prev : { ...prev, [paintedPage]: true }));
      }, 48);
      promoteTimers.set(paintedPage, timer);
      // The active transition only depends on the destination's readiness.
      if (live.current.destination === paintedPage) setPaintVersion((version) => version + 1);
    } else {
      ready.delete(paintedPage);
      setReadyPages((prev) => {
        if (!prev[paintedPage]) return prev;
        const next = { ...prev };
        delete next[paintedPage];
        return next;
      });
      setZPromotedPages((prev) => {
        if (!prev[paintedPage]) return prev;
        const next = { ...prev };
        delete next[paintedPage];
        return next;
      });
    }
  }, [promoteTimers, ready]);
  const failPage = useCallback((failedPage: number) => {
    motion.current?.stop();
    offset.setValue((live.current.page - 1) * live.current.width);
    onPageFailure(failedPage);
  }, [offset, onPageFailure]);

  return (
    <View style={styles.viewport} collapsable={false} {...pan.panHandlers}>
      {slotPages.map((item, slotIndex) => {
        const isCurrent = item !== null && item === page;
        const positioned = item !== null && (isCurrent || Boolean(readyPages[item]));
        // Only promote a slot above zIndex 0 once it is either current OR has finished moving offscreen.
        const slotZ = item === null ? -1 : isCurrent || (positioned && Boolean(zPromotedPages[item])) ? 2 : 0;
        return (
          <View
            key={`slot-${slotIndex}`}
            pointerEvents={isCurrent ? 'auto' : 'none'}
            collapsable={false}
            style={[StyleSheet.absoluteFill, { zIndex: slotZ }]}
          >
            {item !== null ? (
              <PagerPane
                key={retry?.page === item ? `${item}:${retry.count}` : item}
                page={item}
                current={isCurrent}
                positioned={positioned}
                requested={item === destination}
                width={width}
                height={height}
                backgroundColor={backgroundColor}
                offset={offset}
                reportPaint={reportPaint}
                onPageFailure={failPage}
                renderPage={renderPage}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
});

type PagerPaneProps = Pick<
  MushafPagerProps, 'page' | 'width' | 'height' | 'backgroundColor' | 'renderPage' | 'onPageFailure'
> & {
  current: boolean;
  positioned: boolean;
  requested: boolean;
  offset: Animated.Value;
  reportPaint: (page: number, ready: boolean) => void;
};

function PagerPane({
  page, current, positioned, requested, width, height, backgroundColor, offset, reportPaint, onPageFailure, renderPage,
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
        width, height, backgroundColor,
        transform: [{ translateX: positioned ? translateX : 0 }],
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
