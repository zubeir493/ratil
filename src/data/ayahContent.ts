import type { RatilDatabase } from '@/data/db';
import type { AppLanguage } from '@/i18n/useI18n';

export const SAHEEH_INTERNATIONAL_RESOURCE_ID = 20;
export const TAFSIR_SADI_RESOURCE_ID = 91;

export type AyahCommentaryKind = 'translation' | 'tafsir';

export interface AyahCommentaryResult {
  kind: AyahCommentaryKind;
  resourceId: number;
  surah: number;
  ayah: number;
  resolvedFromAyah?: number;
  text: string;
  fromCache: boolean;
}

export class AyahCommentaryUnavailableError extends Error {
  constructor(message = 'Unable to load offline commentary') {
    super(message);
    this.name = 'AyahCommentaryUnavailableError';
  }
}

const COMMENTARY_BUNDLES: Record<AyahCommentaryKind, () => readonly (readonly string[])[]> = {
  tafsir: () => require('./commentary/tafsir-as-sadi.json'),
  translation: () => require('./commentary/saheeh-international.json'),
};

/** Strips HTML tags/footnotes and decodes HTML entities cleanly into readable prose. */
export function sanitizeCommentaryHtml(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<sup\b[^>]*>.*?<\/sup>/gi, '')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function getCommentaryResourceIdForKind(kind: AyahCommentaryKind): number {
  return kind === 'tafsir' ? TAFSIR_SADI_RESOURCE_ID : SAHEEH_INTERNATIONAL_RESOURCE_ID;
}

export function getCommentaryResourceId(language: AppLanguage): number {
  return language === 'ar' ? TAFSIR_SADI_RESOURCE_ID : SAHEEH_INTERNATIONAL_RESOURCE_ID;
}

/**
 * Reads As-Sa'di's Arabic tafseer and Saheeh International's English translation
 * directly from the bundled offline JSON datasets.
 */
export async function getAyahCommentary(params: {
  surah: number;
  ayah: number;
  kind?: AyahCommentaryKind;
  language?: AppLanguage;
  db?: RatilDatabase;
  fetchImpl?: typeof fetch;
}): Promise<AyahCommentaryResult> {
  const surah = Math.max(1, Math.min(114, Math.trunc(params.surah)));
  const ayah = Math.max(1, Math.trunc(params.ayah));
  const kind: AyahCommentaryKind =
    params.kind ?? (params.language === 'ar' ? 'tafsir' : 'translation');
  const resourceId = getCommentaryResourceIdForKind(kind);
  const bundle = COMMENTARY_BUNDLES[kind]();
  const text = bundle[surah - 1]?.[ayah - 1];
  if (!text) throw new AyahCommentaryUnavailableError();
  return { kind, resourceId, surah, ayah, text, fromCache: false };
}
