import * as CFI from '@foliate-js/epubcfi.js';
import type { Book, CommitChunkInput, CommitSegmentInput, ParentMode } from '@/types';
import { openFoliateBook } from '@/services/bookLoader';
import { readBookBytes } from '@/services/tauri';

export interface ChunkingParams { chunkSize: number; chunkOverlap: number; parentChunkSize: number; parentMode: ParentMode; }
export interface SectionChunkResult { segments: CommitSegmentInput[]; chunks: CommitChunkInput[]; nextPositionIndex: number; droppedCfiCount: number; }
export interface ChunkPreviewResult { sectionCount: number; segmentCount: number; chunkCount: number; estimatedTokens: number; }
interface TextSlice { node: Text; start: number; end: number; }
interface Window { start: number; end: number; }

export function estimateTokenCount(text: string): number {
  if (!text.length) return 0;
  const cjk = text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/g)?.length ?? 0;
  const rest = text.replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/g, ' ');
  const words = rest.match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu)?.length ?? 0;
  return Math.max(1, Math.ceil(cjk + words * 1.3));
}

export function composeSectionCfi(innerCfiWrapped: string, sectionIndex: number): string {
  const match = innerCfiWrapped.match(/^epubcfi\((.+)\)$/);
  const inner = match?.[1] ?? innerCfiWrapped;
  return `epubcfi(/6/${(sectionIndex + 1) * 2}!${inner})`;
}

export function findBreakPoint(text: string, targetPos: number, searchRange: number): number {
  const start = Math.max(0, targetPos - searchRange);
  const end = Math.min(text.length, targetPos + searchRange);
  const range = text.slice(start, end);
  const locate = (patterns: RegExp[]): number | null => {
    let best = -1;
    for (const pattern of patterns) { pattern.lastIndex = 0; let match: RegExpExecArray | null; while ((match = pattern.exec(range))) best = Math.max(best, match.index + match[0].length); }
    return best < 0 ? null : start + best;
  };
  return locate([/\n\n/g]) ?? locate([/\n/g]) ?? locate([/(?:。|！|？|；|……|\. |! |\? |; )[”」》"]?[ \t]*/g]) ?? locate([/(?:，|、|：|, |: )/g]) ?? locate([/\s/g]) ?? targetPos;
}

function collectText(doc: Document): { slices: TextSlice[]; flatText: string } {
  const root = doc.body ?? doc.documentElement;
  if (!root) return { slices: [], flatText: '' };
  const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
  const blocks = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'TR']);
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode(node) {
    let parent = node.parentElement;
    while (parent) { if (skip.has(parent.tagName)) return NodeFilter.FILTER_REJECT; parent = parent.parentElement; }
    return node.textContent ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
  } });
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current) { nodes.push(current as Text); current = walker.nextNode(); }
  const slices: TextSlice[] = [];
  const parts: string[] = [];
  let offset = 0;
  let prior: Text | null = null;
  for (const node of nodes) {
    if (prior && prior.parentElement !== node.parentElement && (blocks.has(prior.parentElement?.tagName ?? '') || blocks.has(node.parentElement?.tagName ?? ''))) { parts.push('\n'); offset += 1; }
    const text = node.data;
    slices.push({ node, start: offset, end: offset + text.length });
    parts.push(text); offset += text.length; prior = node;
  }
  return { slices, flatText: parts.join('') };
}

function mapOffset(slices: TextSlice[], offset: number): { node: Text; offset: number } | null {
  for (let i = 0; i < slices.length; i++) {
    const slice = slices[i]!;
    if (offset >= slice.start && offset <= slice.end) return { node: slice.node, offset: offset - slice.start };
  }
  const last = slices.at(-1);
  return last && offset >= last.end ? { node: last.node, offset: last.node.length } : null;
}

function makeWindows(length: number, size: number, overlap: number, text: string): Window[] {
  const windows: Window[] = [];
  let start = 0;
  while (start < length) {
    const target = Math.min(length, start + Math.max(1, size));
    let end = target < length ? findBreakPoint(text, target, Math.max(12, Math.floor(size * 0.15))) : target;
    if (end <= start) end = target;
    windows.push({ start, end });
    if (end >= length) break;
    start = Math.max(start + 1, end - Math.max(0, overlap));
  }
  return windows;
}

function sectionCfi(sectionIndex: number): string { return `epubcfi(/6/${(sectionIndex + 1) * 2}!)`; }

export function chunkSectionDom(params: { doc: Document; sectionIndex: number; chapterTitle: string; bookHash: string; startPositionIndex: number; options: ChunkingParams }): SectionChunkResult {
  const { slices, flatText } = collectText(params.doc);
  const fallback = sectionCfi(params.sectionIndex);
  if (!flatText.trim()) return { segments: [], chunks: [], nextPositionIndex: params.startPositionIndex, droppedCfiCount: 0 };
  const options = params.options;
  const parents = options.parentMode === 'none' ? makeWindows(flatText.length, options.chunkSize, options.chunkOverlap, flatText)
    : options.parentMode === 'full_doc' ? makeWindows(flatText.length, 24000, 0, flatText)
      : makeWindows(flatText.length, options.parentChunkSize, 0, flatText);
  const segments: CommitSegmentInput[] = [];
  const chunks: CommitChunkInput[] = [];
  let position = params.startPositionIndex;
  let droppedCfiCount = 0;
  for (const parent of parents) {
    const segmentText = flatText.slice(parent.start, parent.end).trim();
    if (!segmentText) continue;
    const segmentId = `${params.bookHash}-${params.sectionIndex}-s-${position}`;
    let startCfi = fallback; let endCfi = fallback;
    if (options.parentMode !== 'none') {
      const cfi = rangeCfis(params.doc, slices, parent.start, parent.end, params.sectionIndex);
      if (cfi) [startCfi, endCfi] = cfi; else droppedCfiCount++;
      segments.push({ id: segmentId, sectionIndex: params.sectionIndex, chapterTitle: params.chapterTitle, startCfi, endCfi, positionIndex: position, content: segmentText, tokenCount: estimateTokenCount(segmentText) });
    }
    const childWindows = options.parentMode === 'none' ? [parent] : makeWindows(parent.end - parent.start, options.chunkSize, options.chunkOverlap, flatText.slice(parent.start, parent.end)).map((window) => ({ start: window.start + parent.start, end: window.end + parent.start }));
    for (const child of childWindows) {
      const content = flatText.slice(child.start, child.end).trim();
      if (!content) continue;
      let childStart = fallback; let childEnd = fallback;
      const cfi = rangeCfis(params.doc, slices, child.start, child.end, params.sectionIndex);
      if (cfi) [childStart, childEnd] = cfi; else droppedCfiCount++;
      const childPosition = position++;
      const actualSegmentId = options.parentMode === 'none' ? `${params.bookHash}-${params.sectionIndex}-s-${childPosition}` : segmentId;
      if (options.parentMode === 'none') segments.push({ id: actualSegmentId, sectionIndex: params.sectionIndex, chapterTitle: params.chapterTitle, startCfi: childStart, endCfi: childEnd, positionIndex: childPosition, content, tokenCount: estimateTokenCount(content) });
      chunks.push({ id: `${params.bookHash}-${params.sectionIndex}-c-${childPosition}`, segmentId: actualSegmentId, sectionIndex: params.sectionIndex, chapterTitle: params.chapterTitle, startCfi: childStart, endCfi: childEnd, positionIndex: childPosition, content, tokenCount: estimateTokenCount(content) });
    }
    if (options.parentMode !== 'none') position++;
  }
  return { segments, chunks, nextPositionIndex: position, droppedCfiCount };
}

function rangeCfis(doc: Document, slices: TextSlice[], start: number, end: number, sectionIndex: number): [string, string] | null {
  const first = mapOffset(slices, start); const last = mapOffset(slices, end);
  if (!first || !last) return null;
  try {
    const a = doc.createRange(); a.setStart(first.node, first.offset); a.collapse(true);
    const b = doc.createRange(); b.setStart(last.node, last.offset); b.collapse(true);
    const aCfi = CFI.fromRange(a); const bCfi = CFI.fromRange(b);
    for (const [cfi, point] of [[aCfi, first], [bCfi, last]] as const) {
      const resolved = CFI.toRange(doc, CFI.parse(cfi));
      if (!resolved || resolved.startContainer !== point.node || Math.abs(resolved.startOffset - point.offset) > 1) return null;
    }
    return [composeSectionCfi(aCfi, sectionIndex), composeSectionCfi(bCfi, sectionIndex)];
  } catch { return null; }
}

export function chunkPlainTextSection(params: { text: string; sectionIndex: number; chapterTitle: string; bookHash: string; startPositionIndex: number; options: ChunkingParams }): SectionChunkResult {
  const text = params.text;
  if (!text.trim()) return { segments: [], chunks: [], nextPositionIndex: params.startPositionIndex, droppedCfiCount: 0 };
  const opts = params.options;
  const parents = opts.parentMode === 'none' ? makeWindows(text.length, opts.chunkSize, opts.chunkOverlap, text) : opts.parentMode === 'full_doc' ? makeWindows(text.length, 24000, 0, text) : makeWindows(text.length, opts.parentChunkSize, 0, text);
  const segments: CommitSegmentInput[] = []; const chunks: CommitChunkInput[] = []; let position = params.startPositionIndex;
  for (const parent of parents) {
    const content = text.slice(parent.start, parent.end).trim(); if (!content) continue;
    const sid = `${params.bookHash}-${params.sectionIndex}-s-${position}`;
    if (opts.parentMode !== 'none') segments.push({ id: sid, sectionIndex: params.sectionIndex, chapterTitle: params.chapterTitle, startCfi: sectionCfi(params.sectionIndex), endCfi: sectionCfi(params.sectionIndex), positionIndex: position, content, tokenCount: estimateTokenCount(content) });
    const children = opts.parentMode === 'none' ? [parent] : makeWindows(parent.end - parent.start, opts.chunkSize, opts.chunkOverlap, text.slice(parent.start, parent.end)).map((w) => ({ start: w.start + parent.start, end: w.end + parent.start }));
    for (const w of children) {
      const chunk = text.slice(w.start, w.end).trim(); if (!chunk) continue;
      const idx = position++; const segmentId = opts.parentMode === 'none' ? `${params.bookHash}-${params.sectionIndex}-s-${idx}` : sid;
      if (opts.parentMode === 'none') segments.push({ id: segmentId, sectionIndex: params.sectionIndex, chapterTitle: params.chapterTitle, startCfi: sectionCfi(params.sectionIndex), endCfi: sectionCfi(params.sectionIndex), positionIndex: idx, content: chunk, tokenCount: estimateTokenCount(chunk) });
      chunks.push({ id: `${params.bookHash}-${params.sectionIndex}-c-${idx}`, segmentId, sectionIndex: params.sectionIndex, chapterTitle: params.chapterTitle, startCfi: sectionCfi(params.sectionIndex), endCfi: sectionCfi(params.sectionIndex), positionIndex: idx, content: chunk, tokenCount: estimateTokenCount(chunk) });
    }
    if (opts.parentMode !== 'none') position++;
  }
  return { segments, chunks, nextPositionIndex: position, droppedCfiCount: 0 };
}

export async function previewBookChunking(book: Book, options: ChunkingParams, signal?: AbortSignal): Promise<ChunkPreviewResult> {
  const bytes = await readBookBytes(book.hash);
  const file = new File([bytes], book.fileName, { type: 'application/octet-stream' });
  const foliate = await openFoliateBook(file, book.format);
  const sections = foliate.sections ?? []; let segmentCount = 0; let chunkCount = 0; let estimatedTokens = 0;
  try {
    for (let index = 0; index < sections.length; index++) {
      if (signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
      const section = sections[index]!;
      try {
        const doc = await section.createDocument?.();
        const loaded = doc ? '' : await section.load?.() ?? '';
        const raw = loaded.startsWith('blob:') ? await fetch(loaded).then((response) => response.text()) : loaded;
        const text = new DOMParser().parseFromString(raw, 'text/html').body.textContent ?? '';
        const result = doc ? chunkSectionDom({ doc, sectionIndex: index, chapterTitle: section.href ?? `第 ${index + 1} 节`, bookHash: book.hash, startPositionIndex: 0, options }) : chunkPlainTextSection({ text, sectionIndex: index, chapterTitle: section.href ?? `第 ${index + 1} 节`, bookHash: book.hash, startPositionIndex: 0, options });
        segmentCount += result.segments.length; chunkCount += result.chunks.length; estimatedTokens += result.chunks.reduce((sum, chunk) => sum + chunk.tokenCount, 0);
      } finally { section.unload?.(); }
    }
  } finally { foliate.destroy?.(); }
  return { sectionCount: sections.length, segmentCount, chunkCount, estimatedTokens };
}
