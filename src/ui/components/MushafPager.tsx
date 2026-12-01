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
  const [paintVersion, setPaintVersion] = useState(0);
  const motion = useRef<Animated.CompositeAnimation | null>(null);
  const dragging = useRef(false);
  const completed = useRef<number | null>(null);
  const reduced = useReducedMotion();
  const live = useRef({ page, destination, width, onRequestPage, reduced });
  useLayoutEffect(() => {
    live.current = { page, destination, width, onRequestPage, reduced };
  }, [page, destination, width, onRequestPage, reduced]);

  // A change in viewport width changes the pixel origin of every page.
  useLayoutEffect(() => {
    motion.current?.stop();
    dragging.current = false;
    completed.current = null;
    offset.setValue((live.current.page - 1) * width);
    return () => motion.current?.stop();
  }, [offset, width]);

  useEffect(() => {
    if (completed.current === page) completed.current = null;
    if (destination === null || destination === page || !ready.has(destination)) return;
    if (dragging.current || completed.current !== null) return;

    motion.current?.stop();
    const finish = () => {
      completed.current = destination;
      offset.setValue((destination - 1) * width);
      onPageChange(destination);
    };

    // For jumps, swap directly after painting instead of flying past unloaded pages.
    if (Math.abs(destination - page) !== 1 || reduced) {
      finish();
      return;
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
      if (motion.current === turn) turn.stop();
    };
  }, [destination, offset, onPageChange, page, paintVersion, ready, reduced, width]);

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
        live.current.destination === null && completed.current === null &&
        ready.has(live.current.page) && Math.abs(dx) > 9 && Math.abs(dx) > Math.abs(dy) * 1.25,
      onPanResponderGrant: () => {
        motion.current?.stop();
        dragging.current = true;
      },
      onPanResponderMove: (_, { dx }) => {
        const { page, width: currentWidth, reduced } = live.current;
        const candidate = page + Math.sign(dx);
        const travel = !reduced && ready.has(candidate)
          ? Math.min(currentWidth, Math.abs(dx)) * Math.sign(dx)
          : 0;
        offset.setValue((page - 1) * currentWidth + travel);
      },
      onPanResponderRelease: (_, { dx, vx }) => {
        dragging.current = false;
        const { page, destination, width: currentWidth, onRequestPage } = live.current;
        if (destination !== null) {
          setPaintVersion((version) => version + 1);
          return;
        }
        const candidate = page + Math.sign(dx);
        const turns = Math.abs(dx) >= currentWidth * 0.2 ||
          (Math.abs(dx) > 20 && Math.abs(vx) > 0.34 && Math.sign(dx) === Math.sign(vx));
        if (turns && candidate >= 1 && candidate <= TOTAL_MUSHAF_PAGES) {
          onRequestPage(candidate);
        } else {
          reset();
        }
      },
      onPanResponderTerminate: () => {
        dragging.current = false;
        if (live.current.destination === null) reset();
        else setPaintVersion((version) => version + 1);
      },
    });
  }, [offset, ready]);

  const pages = [...new Set([page - 1, page, page + 1, destination])]
    .filter((item): item is number => item !== null && item >= 1 && item <= TOTAL_MUSHAF_PAGES);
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
    <View style={styles.viewport} {...pan.panHandlers}>
      {pages.map((item) => (
        <PagerPane
          key={retry?.page === item ? `${item}:${retry.count}` : item}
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

  const positioned = current || paintState === 'ready';

  return (
    <Animated.View
      pointerEvents={current ? 'auto' : 'none'}
      style={[styles.pane, {
        width, height, backgroundColor,
        // Keep warming WebViews in the viewport under the current page so paint callbacks keep running.
        zIndex: current ? 2 : positioned ? 1 : 0,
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
