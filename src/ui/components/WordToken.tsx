import React, { useRef } from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import type { MushafWordToken } from '@/data/mushafRepository';

export type WordErrorTone = 'confirmed' | 'resolved' | 'hesitation' | null;

interface WordTokenProps {
  token: MushafWordToken;
  style: ViewStyle;
  visible: boolean;
  hasError?: boolean;
  onPeekWord: (id: string) => void;
  onTapErrorWord?: (token: MushafWordToken) => void;
  onDoubleTapWord: (token: MushafWordToken) => void;
  onPressAyahMarker?: (surah: number, ayah: number) => void;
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
}: WordTokenProps) {
  const lastTap = useRef(0);

  if (token.isMarkerOnly && !onPressAyahMarker) {
    return <View style={style} accessible accessibilityRole="text" accessibilityLabel={`Ayah ${token.ayah}`} />;
  }

  function handlePress() {
    if (token.isMarkerOnly) {
      onPressAyahMarker?.(token.surah, token.ayah);
      return;
    }
    if (hasError && onTapErrorWord) {
      onTapErrorWord(token);
      return;
    }
    const now = Date.now();
    if (now - lastTap.current < 280) {
      lastTap.current = 0;
      onDoubleTapWord(token);
      return;
    }
    lastTap.current = now;
    if (!visible) onPeekWord(token.id);
  }

  return (
    <Pressable
      style={style}
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLanguage={visible && !token.isMarkerOnly ? 'ar' : undefined}
      accessibilityLabel={
        token.isMarkerOnly ? `Reveal or hide ayah ${token.ayah}` :
          visible ? token.text : 'Hidden word'
      }
      accessibilityActions={token.isMarkerOnly ? undefined : [{ name: 'bookmark', label: 'Toggle word bookmark' }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'bookmark') onDoubleTapWord(token);
      }}
    />
  );
});
