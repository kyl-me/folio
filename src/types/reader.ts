export type ReaderThemeId = 'light' | 'sepia' | 'grass' | 'gray' | 'dark' | 'midnight';

export type FlowMode = 'paginated' | 'scrolled';

export type FontFamilyId = 'system' | 'serif' | 'sans' | 'kai' | 'mono';

export interface ReaderSettings {
  theme: ReaderThemeId;
  fontSize: number;
  lineHeight: number;
  fontFamily: FontFamilyId;
  marginX: number;
  marginY: number;
  maxInlineSize: number;
  flow: FlowMode;
  columns: 1 | 2;
  paragraphSpacing: number;
  justify: boolean;
}

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  theme: 'sepia',
  fontSize: 18,
  lineHeight: 1.75,
  fontFamily: 'serif',
  marginX: 56,
  marginY: 40,
  maxInlineSize: 780,
  flow: 'paginated',
  columns: 2,
  paragraphSpacing: 0.75,
  justify: true,
};

export interface TocItem {
  id: string;
  label: string;
  href: string;
  subitems?: TocItem[];
}

export interface BookSearchMatch {
  cfi: string;
  excerpt: string;
  chapterTitle?: string;
}

export interface ActiveSelection {
  cfi: string;
  text: string;
  rect: {
    left: number;
    top: number;
    right: number;
    bottom: number;
  };
  sectionIndex?: number;
  chapterTitle?: string;
}

export interface CitationJumpTarget {
  bookHash: string;
  cfi: string;
  endCfi?: string;
  quote?: string;
  chapterTitle?: string;
  nonce: number;
}
