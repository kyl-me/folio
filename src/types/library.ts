export type BookFormat = 'EPUB' | 'PDF' | 'MOBI' | 'AZW3' | 'AZW' | 'FB2' | 'CBZ' | 'TXT' | 'HTML' | 'MD';

export type ReadingStatus = 'unread' | 'reading' | 'finished';

export interface Book {
  hash: string;
  title: string;
  author: string;
  format: BookFormat;
  fileName: string;
  fileSize: number;
  hasCover: boolean;
  coverUrl?: string;
  description?: string;
  language?: string;
  publisher?: string;
  tags: string[];
  status: ReadingStatus;
  progress: number;
  lastLocation?: string;
  lastChapter?: string;
  addedAt: number;
  updatedAt: number;
  lastOpenedAt?: number;
}

export interface BookMetadataPatch {
  title?: string;
  author?: string;
  description?: string;
  language?: string;
  publisher?: string;
  tags?: string[];
  status?: ReadingStatus;
}

export interface ReadingProgress {
  bookHash: string;
  cfi: string;
  fraction: number;
  sectionIndex: number;
  chapterTitle?: string;
  positionIndex?: number;
  page?: number;
  totalPages?: number;
  updatedAt: number;
}

export type AnnotationType = 'highlight' | 'underline' | 'squiggly' | 'bookmark';

export type AnnotationColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple';

export interface BookAnnotation {
  id: string;
  bookHash: string;
  type: AnnotationType;
  cfi: string;
  text: string;
  note: string;
  color: AnnotationColor;
  chapterTitle?: string;
  sectionIndex?: number;
  createdAt: number;
  updatedAt: number;
}

export interface ImportBookResult {
  book: Book;
  duplicate: boolean;
}

export interface ScannedBookFile {
  path: string;
  fileName: string;
  format: BookFormat;
  fileSize: number;
}
