import * as CFI from '@foliate-js/epubcfi.js';
import type { ReadingProgress } from '@/types';
import { sectionChunkBounds } from '@/services/tauri';

function point(cfi: string, section: number, end: boolean): string | null {
  if (!cfi?.startsWith('epubcfi(') || !cfi.endsWith(')')) return null;
  try {
    const [spine, path] = CFI.collapse(CFI.parse(cfi), end);
    if (spine?.length !== 2 || spine[0]?.index !== 6 || spine[1]?.index !== 2 * (section + 1)
      || !path?.length || path.some(p => !Number.isSafeInteger(p.index) || p.index < 0
        || (p.offset != null && (!Number.isSafeInteger(p.offset) || p.offset < 0)) || p.spatial || p.temporal != null)) return null;
    return CFI.collapse(cfi, end);
  } catch {
    return null;
  }
}

// Only include complete chunks. Overlap means even a chunk starting on a read
// page may contain unseen paragraphs. Missing text locations fail closed.
export function isReadRange(progress: ReadingProgress, startCfi: string, endCfi: string): boolean {
  const boundary = point(progress.cfi, progress.sectionIndex, true);
  const start = point(startCfi, progress.sectionIndex, false);
  const end = point(endCfi, progress.sectionIndex, true);
  return !!(boundary && start && end && CFI.compare(start, end) <= 0 && CFI.compare(end, boundary) <= 0);
}

export async function readingLimits(kbId: string, progress: ReadingProgress) {
  const { sectionIndex, bookHash, positionIndex } = progress;
  const previous = { maxSectionIndex: sectionIndex - 1, maxPositionIndex: positionIndex ?? undefined };
  if (!point(progress.cfi, sectionIndex, true)) return previous;
  const bounds = await sectionChunkBounds(kbId, bookHash, sectionIndex);
  let lastRead: number | undefined;
  for (const [position, start, end] of bounds) {
    if (!isReadRange(progress, start, end)) break;
    lastRead = position;
  }
  return lastRead == null ? previous : {
    maxSectionIndex: sectionIndex,
    maxPositionIndex: Math.min(lastRead, positionIndex ?? lastRead),
  };
}

export function bookmarkOnPage(bookmark: string, page: string): boolean {
  if (bookmark === page) return true;
  if (!bookmark.startsWith('epubcfi(') || !page.startsWith('epubcfi(')) return false;
  try {
    const anchor = CFI.collapse(bookmark);
    return CFI.compare(CFI.collapse(page), anchor) <= 0 && CFI.compare(anchor, CFI.collapse(page, true)) < 0;
  } catch {
    return false;
  }
}
