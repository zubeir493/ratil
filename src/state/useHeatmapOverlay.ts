import { useCallback, useEffect, useMemo, useState, type MutableRefObject } from 'react';
import {
  getRatilDatabase,
  type PageHeatmapOverlay,
  type RatilDatabase,
} from '@/data/db';
import {
  TOTAL_MUSHAF_PAGES,
  getPageForAyah,
  type MushafWordToken,
} from '@/data/mushafRepository';
import { patchUxState } from '@/state/uxPersistence';
import type { WordErrorTone } from '@/ui/components/WordToken';

function pageFromCoordKey(key: string): number {
  const first = key.indexOf(':');
  const second = key.indexOf(':', first + 1);
  if (first <= 0 || second <= first) return 1;
  const surah = Number(key.slice(0, first));
  const ayah = Number(key.slice(first + 1, second));
  if (!Number.isInteger(surah) || !Number.isInteger(ayah)) return 1;
  return getPageForAyah(surah, ayah);
}

function mergeOverlayBucket<T>(
  activePage: number,
  destination: number | null,
  liveByPage: Record<number, Record<string, T>>,
  heatmapOverlays: Record<number, PageHeatmapOverlay>,
  includeHeatmap: boolean,
  pickPersisted: (overlay: PageHeatmapOverlay) => Record<string, T>
): Record<number, Record<string, T>> {
  const out: Record<number, Record<string, T>> = {};
  const pages = new Set<number>([activePage, activePage - 1, activePage + 1]);
  if (destination !== null) pages.add(destination);
  for (const key of Object.keys(liveByPage)) pages.add(Number(key));
  for (const p of pages) {
    if (p < 1 || p > TOTAL_MUSHAF_PAGES) continue;
    const overlay = includeHeatmap ? heatmapOverlays[p] : undefined;
    const persisted = overlay ? pickPersisted(overlay) : undefined;
    const live = liveByPage[p];
    if (!persisted && !live) continue;
    out[p] = persisted && live ? { ...persisted, ...live } : live ?? persisted!;
  }
  return out;
}

export interface UseHeatmapOverlayOptions {
  activePage: number;
  activePageRef: MutableRefObject<number>;
  isSuspendedForMic: boolean;
  initialShowStabilityHeatmap?: boolean;
  dbRef: MutableRefObject<RatilDatabase | null>;
  unmountedRef: MutableRefObject<boolean>;
}

export function useHeatmapOverlay({
  activePage,
  activePageRef,
  isSuspendedForMic,
  initialShowStabilityHeatmap = false,
  dbRef,
  unmountedRef,
}: UseHeatmapOverlayOptions) {
  const [showStabilityHeatmap, setShowStabilityHeatmap] = useState(initialShowStabilityHeatmap);
  const [heatmapOverlays, setHeatmapOverlays] = useState<
    Record<number, PageHeatmapOverlay>
  >({});
  const [heatmapRevision, setHeatmapRevision] = useState(0);
  const [bookmarkedWords, setBookmarkedWords] = useState<Record<string, true>>({});

  const bookmarksByPage = useMemo(() => {
    const byPage: Record<number, Record<string, true>> = {};
    for (const key of Object.keys(bookmarkedWords)) {
      const page = pageFromCoordKey(key);
      let bucket = byPage[page];
      if (!bucket) {
        bucket = {};
        byPage[page] = bucket;
      }
      bucket[key] = true;
    }
    return byPage;
  }, [bookmarkedWords]);

  const loadHeatmapForPage = useCallback(
    async (page: number) => {
      try {
        const db = dbRef.current ?? (await getRatilDatabase());
        dbRef.current = db;
        const overlay = await db.getPageHeatmapOverlay(page);
        if (!unmountedRef.current) {
          setHeatmapOverlays((prev) => ({ ...prev, [page]: overlay }));
        }
      } catch {
        // Ignore heatmap load failure
      }
    },
    [dbRef, unmountedRef]
  );

  useEffect(() => {
    if (!showStabilityHeatmap || isSuspendedForMic) return;
    void loadHeatmapForPage(activePage);
    if (activePage > 1) void loadHeatmapForPage(activePage - 1);
    if (activePage < TOTAL_MUSHAF_PAGES) void loadHeatmapForPage(activePage + 1);
  }, [activePage, heatmapRevision, isSuspendedForMic, loadHeatmapForPage, showStabilityHeatmap]);

  const bumpHeatmapRevision = useCallback(() => {
    setHeatmapRevision((r) => r + 1);
  }, []);

  const toggleStabilityHeatmap = useCallback(
    (enabled: boolean) => {
      setShowStabilityHeatmap(enabled);
      patchUxState({ showStabilityHeatmap: enabled });
      void dbRef.current?.saveReaderSettings({ showStabilityHeatmap: enabled });
    },
    [dbRef]
  );

  const resetStabilityHeatmap = useCallback(
    async (onClearLiveState?: () => void) => {
      const db = dbRef.current ?? (await getRatilDatabase());
      dbRef.current = db;
      await db.resetStabilityHeatmap();
      if (!unmountedRef.current) {
        setHeatmapOverlays({});
        setBookmarkedWords({});
        onClearLiveState?.();
        setHeatmapRevision((r) => r + 1);
      }
    },
    [dbRef, unmountedRef]
  );

  const handleDoubleTapWord = useCallback(
    (token: MushafWordToken) => {
      if (token.isMarkerOnly) return;
      setBookmarkedWords((prev) => {
        const next = { ...prev };
        if (next[token.id]) {
          delete next[token.id];
        } else {
          next[token.id] = true;
        }
        return next;
      });
      void (async () => {
        try {
          const db = dbRef.current ?? (await getRatilDatabase());
          dbRef.current = db;
          await db.toggleManualWeakMark({
            surah: token.surah,
            ayah: token.ayah,
            word: token.word,
          });
          await loadHeatmapForPage(activePageRef.current);
          setHeatmapRevision((r) => r + 1);
        } catch {
          // Non-fatal if DB unavailable
        }
      })();
    },
    [activePageRef, dbRef, loadHeatmapForPage]
  );

  const getMergedOverlays = useCallback(
    (
      destination: number | null,
      masked: boolean,
      errorsByPage: Record<number, Record<string, WordErrorTone>>
    ) => {
      const includeHeatmap = showStabilityHeatmap && !masked;
      return {
        errorsByPage: mergeOverlayBucket(
          activePage,
          destination,
          errorsByPage,
          heatmapOverlays,
          includeHeatmap,
          (o) => o.wordErrors
        ),
        bookmarksByPage: mergeOverlayBucket(
          activePage,
          destination,
          bookmarksByPage,
          heatmapOverlays,
          includeHeatmap,
          (o) => o.bookmarkedWords
        ),
      };
    },
    [activePage, bookmarksByPage, heatmapOverlays, showStabilityHeatmap]
  );

  return useMemo(
    () => ({
      showStabilityHeatmap,
      setShowStabilityHeatmap,
      heatmapOverlays,
      heatmapRevision,
      bookmarksByPage,
      loadHeatmapForPage,
      bumpHeatmapRevision,
      toggleStabilityHeatmap,
      resetStabilityHeatmap,
      handleDoubleTapWord,
      getMergedOverlays,
    }),
    [
      bookmarksByPage,
      bumpHeatmapRevision,
      getMergedOverlays,
      handleDoubleTapWord,
      heatmapOverlays,
      heatmapRevision,
      loadHeatmapForPage,
      resetStabilityHeatmap,
      showStabilityHeatmap,
      toggleStabilityHeatmap,
    ]
  );
}
