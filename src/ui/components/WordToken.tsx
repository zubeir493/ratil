import React, { useEffect, useRef } from 'react';
import { Pressable, View, type GestureResponderEvent, type ViewStyle } from 'react-native';
import type { MushafWordToken } from '@/data/mushafRepository';

export type WordErrorTone = 'confirmed' | 'resolved' | 'hesitation' | 'pronunciation' | null;

const LONG_PRESS_DELAY_MS = 500;
const LONG_PRESS_MOVE_SLOP_PX = 8;

interface WordTokenProps {
  token: MushafWordToken;
  style: ViewStyle;
  visible: boolean;
  hasError?: boolean;
  onPeekWord: (id: string) => void;
  onTapErrorWord?: (token: MushafWordToken) => void;
  onDoubleTapWord: (token: MushafWordToken) => void;
  onPressAyahMarker?: (surah: number, ayah: number) => void;
  onLongPressAyah?: (surah: number, ayah: number) => void;
  onTapBlank?: () => void;
}

export const WordToken = React.memo(function WordToken({
  token,
  style,
  visible,
  hasError = false,
  onPeekWord,
  onTapErrorWord,
  onDoubleTapWord,
  onPressAyahMarker,
  onLongPressAyah,
  onTapBlank,
}: WordTokenProps) {
  const lastTap = useRef(0);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchOriginRef = useRef<{ x: number; y: number } | null>(null);
  const didLongPressRef = useRef(false);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const clearSingleTapTimer = () => {
    if (singleTapTimerRef.current !== null) {
      clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
  };

  useEffect(() => () => {
    clearLongPressTimer();
    clearSingleTapTimer();
  }, []);

  if (token.isMarkerOnly && !onPressAyahMarker) {
    return <View style={style} accessible accessibilityRole="text" accessibilityLabel={`Ayah ${token.ayah}`} />;
  }

  function handleTouchStart(event: GestureResponderEvent) {
    clearLongPressTimer();
    didLongPressRef.current = false;
    touchOriginRef.current = {
      x: event.nativeEvent.pageX,
      y: event.nativeEvent.pageY,
    };
    if (!token.isMarkerOnly && onLongPressAyah) {
      longPressTimerRef.current = setTimeout(() => {
        longPressTimerRef.current = null;
        didLongPressRef.current = true;
        onLongPressAyah(token.surah, token.ayah);
      }, LONG_PRESS_DELAY_MS);
    }
  }

  function handleTouchMove(event: GestureResponderEvent) {
    if (longPressTimerRef.current === null || !touchOriginRef.current) return;
    const dx = event.nativeEvent.pageX - touchOriginRef.current.x;
    const dy = event.nativeEvent.pageY - touchOriginRef.current.y;
    if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_SLOP_PX) {
      clearLongPressTimer();
    }
  }

  function handleTouchEnd() {
    clearLongPressTimer();
    touchOriginRef.current = null;
  }

  function handlePress() {
    if (didLongPressRef.current) {
      didLongPressRef.current = false;
      return;
    }
    if (token.isMarkerOnly) {
      onPressAyahMarker?.(token.surah, token.ayah);
      return;
    }
    if (hasError && onTapErrorWord) {
      onTapErrorWord(token);
      return;
    }
    const now = Date.now();
    if (now - lastTap.current < 260) {
      clearSingleTapTimer();
      lastTap.current = 0;
      onDoubleTapWord(token);
      return;
    }
    lastTap.current = now;
    if (!visible) {
      onPeekWord(token.id);
      return;
    }
    if (onTapBlank) {
      clearSingleTapTimer();
      singleTapTimerRef.current = setTimeout(() => {
        singleTapTimerRef.current = null;
        lastTap.current = 0;
        onTapBlank();
      }, 260);
    }
  }

  return (
    <Pressable
      style={style}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLanguage={visible && !token.isMarkerOnly ? 'ar' : undefined}
      accessibilityLabel={
        token.isMarkerOnly ? `Reveal or hide ayah ${token.ayah}` :
          visible ? token.text : 'Hidden word'
      }
      accessibilityActions={[
        ...(token.isMarkerOnly
          ? []
          : [
              { name: 'bookmark', label: 'Toggle word bookmark' },
              ...(onLongPressAyah ? [{ name: 'longpress', label: 'Open ayah actions' }] : []),
            ]),
      ]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'bookmark') onDoubleTapWord(token);
        else if (event.nativeEvent.actionName === 'longpress') onLongPressAyah?.(token.surah, token.ayah);
      }}
    />
  );
});
