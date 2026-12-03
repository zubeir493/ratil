import React from 'react';
import { AppHubTopBar, MushafReaderTopBar } from '@/components/ui/TopNavBar';
import type { AppMode } from '@/state/appMode';
import type { ThemePalette } from '@/theme/tokens';

export interface TopBarProps {
  theme: ThemePalette;
  topInset: number;
  activeMode: AppMode;
  activePage: number;
  destination: number | null;
  surahName: string;
  juz: number;
  hizb?: number;
  hasBookmarks?: boolean;
  onRequestPage: (page: number) => void;
  onOpenContents: () => void;
  onOpenSearch: () => void;
  onOpenMenu: () => void;
  onOpenSettings?: () => void;
}

export function TopBar({
  theme,
  topInset,
  activeMode,
  activePage,
  destination,
  surahName,
  juz,
  hizb = 1,
  hasBookmarks = false,
  onRequestPage,
  onOpenContents,
  onOpenSearch,
  onOpenMenu,
  onOpenSettings,
}: TopBarProps) {
  if (activeMode === 'test') {
    return (
      <AppHubTopBar
        theme={theme}
        topInset={topInset}
        onOpenMenu={onOpenMenu}
        onOpenSettings={onOpenSettings ?? onOpenMenu}
      />
    );
  }

  return (
    <MushafReaderTopBar
      theme={theme}
      topInset={topInset}
      surahName={surahName}
      activePage={activePage}
      juz={juz}
      hizb={hizb}
      destination={destination}
      hasBookmarks={hasBookmarks}
      onRequestPage={onRequestPage}
      onOpenMenu={onOpenMenu}
      onOpenContents={onOpenContents}
      onOpenSearch={onOpenSearch}
      onOpenSettings={onOpenSettings ?? onOpenMenu}
    />
  );
}
