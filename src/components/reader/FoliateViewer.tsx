import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import '@foliate-js/view.js';
import { Overlayer } from '@foliate-js/overlayer.js';
import type { FoliateBook, FoliateViewElement, FoliateSearchEvent } from '@foliate-js/view.js';
import type { ActiveSelection, AnnotationColor, Book, BookAnnotation, BookSearchMatch, ReadingProgress, ReaderSettings, TocItem } from '@/types';
import { useAppStore } from '@/stores/appStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { deleteAnnotation, readBookBytes, getReadingProgress, saveReadingProgress, listAnnotations, upsertAnnotation } from '@/services/tauri';
import { blobToDataUrl, extractMetadataPatch, openFoliateBook } from '@/services/bookLoader';
import { ANNOTATION_COLORS, buildReaderStyles } from './ReaderThemes';
import { SelectionToolbar } from './SelectionToolbar';

export interface FoliateViewerHandle {
  goTo(target: string | number): void;
  prev(): void;
  next(): void;
  goToFraction(fraction: number): void;
  search(query: string): void;
  clearSearch(): void;
  addOrUpdateAnnotation(ann: BookAnnotation): void;
  removeAnnotation(annotation: BookAnnotation): void;
}
interface ViewerProps {
  book: Book;
  onProgress: (progress: ReadingProgress) => void;
  onChapter: (chapter: string) => void;
  onSearchResults: (matches: BookSearchMatch[], searching: boolean) => void;
  onToc: (toc: TocItem[]) => void;
  onAnnotationsChange?: (annotations: BookAnnotation[]) => void;
}
interface RelocateDetail { cfi?: string; fraction?: number; section?: { current: number; total?: number }; location?: { current?: number; total?: number }; tocItem?: { label?: string }; }
interface LoadDetail { doc?: Document; index?: number; }
interface DrawDetail { annotation?: { annotation?: BookAnnotation; type?: BookAnnotation['type']; color?: AnnotationColor }; draw?: (fn: (rects: DOMRectList | DOMRect[], options?: Record<string, unknown>) => SVGElement, options?: Record<string, unknown>) => void; }
interface ShowDetail { value?: string; }
const getDetail = <T,>(event: Event): T => (event as CustomEvent<T>).detail;

const canHandlePageKey = (event: KeyboardEvent, view: FoliateViewElement, bookHash: string) => {
  const state = useAppStore.getState();
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || document.hidden
    || state.activeTab !== 'reader' || state.activeBookHash !== bookHash || !view.getBoundingClientRect().width) return false;
  // Events from section iframes use that frame's Element constructor.
  const target = event.target as Element | null;
  return target?.nodeType !== Node.ELEMENT_NODE || !target.closest('input, textarea, select, button, a[href], [contenteditable], [role="textbox"], [role="dialog"]');
};

export const FoliateViewer = forwardRef<FoliateViewerHandle, ViewerProps>(function FoliateViewer({ book, onProgress, onChapter, onSearchResults, onToc, onAnnotationsChange }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<FoliateViewElement | null>(null);
  const bookRef = useRef<FoliateBook | null>(null);
  const citationCleanup = useRef<(() => void) | null>(null);
  const loadedAnnotations = useRef<BookAnnotation[]>([]);
  const settingsRef = useRef(useSettingsStore.getState().settings.reader);
  const annotationsChangeRef = useRef(onAnnotationsChange);
  const lastTheme = useRef(settingsRef.current.theme);
  const [viewReady, setViewReady] = useState(false);

  const searchRunRef = useRef(0);
  const searchClearedRef = useRef(-1);
  const [selection, setSelection] = useState<ActiveSelection | null>(null);
  const [noteEditor, setNoteEditor] = useState<BookAnnotation | null>(null);
  const settings = useSettingsStore((state) => state.settings.reader);
  const pendingCitationJump = useAppStore((state) => state.pendingCitationJump);
  const activeTab = useAppStore((state) => state.activeTab);
  const clearCitationJump = useAppStore((state) => state.clearCitationJump);
  const patchLocalProgress = useLibraryStore((state) => state.patchLocalProgress);
  settingsRef.current = settings;
  annotationsChangeRef.current = onAnnotationsChange;

  const applySettings = (view: FoliateViewElement, value: ReaderSettings) => {
    view.renderer.setStyles?.(buildReaderStyles(value));
    view.renderer.setAttribute('flow', value.flow);
    view.renderer.setAttribute('max-column-count', String(value.columns));
    view.renderer.setAttribute('max-inline-size', `${value.maxInlineSize}px`);
    for (const name of ['margin-top', 'margin-bottom'] as const) view.renderer.setAttribute(name, `${value.marginY}px`);
    for (const name of ['margin-left', 'margin-right'] as const) view.renderer.setAttribute(name, `${value.marginX}px`);
    view.renderer.setAttribute('gap', '5%');
  };

  const notifyAnnotations = (items: BookAnnotation[]) => annotationsChangeRef.current?.([...items]);
  const renderAnnotation = (view: FoliateViewElement, annotation: BookAnnotation) => {
    if (annotation.type !== 'bookmark') void view.addAnnotation({ value: annotation.cfi, annotation });
  };

  useImperativeHandle(ref, () => ({
    goTo: (target) => { void viewRef.current?.goTo(target); },
    prev: () => { void viewRef.current?.prev(); },
    next: () => { void viewRef.current?.next(); },
    goToFraction: (fraction) => { void viewRef.current?.goToFraction(fraction); },
    search: (query) => {
      const view = viewRef.current;
      if (!view) return;
      const run = ++searchRunRef.current;
      if (!query.trim()) { view.clearSearch(); onSearchResults([], false); return; }
      void (async () => {
        const matches: BookSearchMatch[] = [];
        onSearchResults(matches, true);
        try {
          for await (const result of view.search({ query })) {
            if (run !== searchRunRef.current) {
              // Cancelled by "clear": the generator may have drawn highlights after clearSearch().
              if (searchClearedRef.current === searchRunRef.current) view.clearSearch();
              return;
            }
            if (result === 'done') break;
            const add = (item: FoliateSearchEvent, label?: string) => {
              if (item.cfi) matches.push({ cfi: item.cfi, excerpt: `${item.excerpt?.pre ?? ''}${item.excerpt?.match ?? ''}${item.excerpt?.post ?? ''}`, chapterTitle: item.label ?? label });
            };
            add(result);
            for (const sub of result.subitems ?? []) add(sub, result.label);
            onSearchResults([...matches], true);
          }
        } catch (error) {
          if (run === searchRunRef.current) useAppStore.getState().pushToast({ kind: 'error', title: '书内搜索失败', detail: error instanceof Error ? error.message : String(error) });
        } finally {
          if (run === searchRunRef.current) onSearchResults([...matches], false);
        }
      })();
    },
    clearSearch: () => {
      searchRunRef.current += 1;
      searchClearedRef.current = searchRunRef.current;
      viewRef.current?.clearSearch();
      onSearchResults([], false);
    },
    addOrUpdateAnnotation: (ann) => {
      loadedAnnotations.current = [...loadedAnnotations.current.filter((item) => item.id !== ann.id), ann];
      if (ann.type !== 'bookmark') void viewRef.current?.addAnnotation({ value: ann.cfi, annotation: ann });
    },
    removeAnnotation: (annotation) => {
      loadedAnnotations.current = loadedAnnotations.current.filter((item) => item.id !== annotation.id);
      const remaining = loadedAnnotations.current.filter((item) => item.cfi === annotation.cfi && item.type !== 'bookmark');
      void (async () => {
        const view = viewRef.current;
        if (!view) return;
        await view.deleteAnnotation({ value: annotation.cfi });
        for (const item of remaining) renderAnnotation(view, item);
      })();
    },
  }), [onSearchResults]);

  useEffect(() => {
    let disposed = false;
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingProgress: ReadingProgress | null = null;
    const flushProgress = () => {
      if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null; }
      if (!pendingProgress) return;
      const progress = pendingProgress;
      pendingProgress = null;
      void saveReadingProgress(progress);
    };
    setSelection(null);
    setNoteEditor(null);
    loadedAnnotations.current = [];
    searchRunRef.current += 1;
    setViewReady(false);
    const listeners: Array<[EventTarget, string, EventListener]> = [];
    const docControllers = new Map<Document, AbortController>();
    const listen = <T,>(target: EventTarget, name: string, callback: (detail: T, event: Event) => void) => {
      const handler: EventListener = (event) => callback(getDetail<T>(event), event);
      target.addEventListener(name, handler);
      listeners.push([target, name, handler]);
    };
    const open = async () => {
      const [bytes, savedProgress, annotations] = await Promise.all([readBookBytes(book.hash), getReadingProgress(book.hash), listAnnotations(book.hash)]);
      if (disposed) return;
      loadedAnnotations.current = annotations;
      notifyAnnotations(annotations);
      const file = new File([bytes], book.fileName);
      const foliateBook = await openFoliateBook(file, book.format);
      if (disposed) { foliateBook.destroy?.(); return; }
      bookRef.current = foliateBook;
      const makeToc = (items: FoliateBook['toc'], depth = 0): TocItem[] => (items ?? []).map((item, index) => ({ id: `${depth}-${index}-${item.href ?? item.label ?? ''}`, label: item.label ?? '未命名章节', href: item.href ?? '', subitems: item.subitems ? makeToc(item.subitems, depth + 1) : undefined }));
      onToc(makeToc(foliateBook.toc));
      const view = document.createElement('foliate-view') as FoliateViewElement;
      viewRef.current = view;
      host.current?.replaceChildren(view);
      listen<RelocateDetail>(view, 'relocate', (detail) => {
        setSelection(null);
        for (const { doc } of view.renderer.getContents()) doc.getSelection()?.removeAllRanges();
        const cfi = detail.cfi ?? view.lastLocation?.cfi;
        if (!cfi) return;
        const fraction = Math.max(0, Math.min(1, detail.fraction ?? 0));
        const sectionIndex = Math.max(0, detail.section?.current ?? 0);
        const chapterTitle = detail.tocItem?.label ?? '';
        onChapter(chapterTitle);
        const progress: ReadingProgress = { bookHash: book.hash, cfi, fraction, sectionIndex, chapterTitle, page: detail.location?.current, totalPages: detail.location?.total, updatedAt: Date.now() };
        onProgress(progress);
        patchLocalProgress(book.hash, fraction, chapterTitle, cfi);
        pendingProgress = progress;
        if (saveTimer !== null) clearTimeout(saveTimer);
        saveTimer = setTimeout(flushProgress, 800);
      });
      listen<LoadDetail>(view, 'load', ({ doc, index }) => {
        if (!doc || index === undefined) return;
        docControllers.get(doc)?.abort();
        const controller = new AbortController();
        docControllers.set(doc, controller);
        const { signal } = controller;
        const iframe = doc.defaultView?.frameElement;
        const selectionChanged = () => {
          if (disposed || useAppStore.getState().activeTab !== 'reader' || document.hidden) return;
          const selected = doc.getSelection();
          if (!selected || selected.isCollapsed || !selected.toString().trim()) { setSelection(null); return; }
          const range = selected.getRangeAt(0);
          const box = range.getBoundingClientRect();
          const frameBox = iframe?.getBoundingClientRect();
          const cfi = view.getCFI(index, range);
          setSelection({ cfi, text: selected.toString().trim(), rect: { left: (frameBox?.left ?? 0) + box.left, top: (frameBox?.top ?? 0) + box.top, right: (frameBox?.left ?? 0) + box.right, bottom: (frameBox?.top ?? 0) + box.bottom }, sectionIndex: index, chapterTitle: view.lastLocation?.tocItem?.label });
        };
        doc.addEventListener('mouseup', selectionChanged, { signal });
        doc.addEventListener('keyup', selectionChanged, { signal });
        doc.addEventListener('click', () => citationCleanup.current?.(), { signal });
        doc.addEventListener('keydown', (event) => {
          if (!canHandlePageKey(event, view, book.hash)) return;
          if (event.key === 'ArrowLeft' || event.key === 'PageUp') { event.preventDefault(); void view.prev(); }
          else if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') { event.preventDefault(); void view.next(); }
        }, { signal });
        for (const annotation of loadedAnnotations.current) renderAnnotation(view, annotation);
      });
      listen<DrawDetail>(view, 'draw-annotation', ({ annotation: detailAnnotation, draw }) => {
        const annotation = detailAnnotation?.annotation ?? detailAnnotation;
        if (!draw || !annotation || annotation.type === 'bookmark') return;
        const palette = ANNOTATION_COLORS[annotation.color ?? 'yellow'][settingsRef.current.theme === 'dark' || settingsRef.current.theme === 'midnight' ? 'dark' : 'light'];
        const func = annotation.type === 'underline' ? Overlayer.underline : annotation.type === 'squiggly' ? Overlayer.squiggly : Overlayer.highlight;
        draw(func, { color: annotation.type === 'highlight' ? palette.fill : palette.stroke, opacity: 0.45, width: 2 });
      });
      listen<{ index?: number }>(view, 'create-overlay', () => {
        for (const annotation of loadedAnnotations.current) renderAnnotation(view, annotation);
      });
      listen<ShowDetail>(view, 'show-annotation', ({ value }) => {
        if (!value) return;
        const item = loadedAnnotations.current.find((annotation) => annotation.cfi === value);
        if (item) setNoteEditor(item);
      });
      await view.open(foliateBook);
      if (disposed) return;
      applySettings(view, settingsRef.current);
      view.style.display = 'block';
      view.style.width = '100%';
      view.style.height = '100%';
      const pendingJump = useAppStore.getState().pendingCitationJump;
      const citationJump = pendingJump?.bookHash === book.hash ? pendingJump : null;
      const initial = citationJump?.cfi ?? savedProgress?.cfi ?? book.lastLocation;
      if (initial) { 
        try {
          const destination = await view.goTo(initial);
          if (!destination) await view.init({ showTextStart: true });
        } catch { await view.init({ showTextStart: true }); }
      } else await view.init({ showTextStart: true });
      if (disposed) return;
      setViewReady(true);
      if (!book.hasCover || !book.author) {
        if (!book.hasCover) { const cover = await foliateBook.getCover?.(); if (cover && !disposed) await useLibraryStore.getState().saveCover(book.hash, await blobToDataUrl(cover)); }
        if (!book.author && !disposed) { const metadata = extractMetadataPatch(foliateBook.metadata); if (Object.keys(metadata).length) await useLibraryStore.getState().updateBook(book.hash, metadata); }
      }
    };
    void open().catch((error: unknown) => { if (!disposed) useAppStore.getState().pushToast({ kind: 'error', title: '无法打开书籍', detail: error instanceof Error ? error.message : String(error) }); });
    return () => {
      disposed = true;
      setViewReady(false);
      flushProgress();
      for (const controller of docControllers.values()) controller.abort();
      for (const [target, name, listener] of listeners) target.removeEventListener(name, listener);
      viewRef.current?.close(); viewRef.current?.remove();
      bookRef.current?.destroy?.();
      viewRef.current = null; bookRef.current = null;
    };
  }, [book.hash]);
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    applySettings(view, settings);
    if (lastTheme.current !== settings.theme) {
      lastTheme.current = settings.theme;
      for (const annotation of loadedAnnotations.current) {
        if (annotation.type !== 'bookmark') void view.addAnnotation({ value: annotation.cfi, annotation });
      }
    }
  }, [settings]);

  useEffect(() => {
    if (!viewReady) return;
    const keydown = (event: KeyboardEvent) => {
      const view = viewRef.current;
      if (!view || !canHandlePageKey(event, view, book.hash)) return;
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') { event.preventDefault(); void view.prev(); }
      else if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') { event.preventDefault(); void view.next(); }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [viewReady, book.hash]);

  useEffect(() => {
    const jump = pendingCitationJump;
    const view = viewRef.current;
    const container = host.current;
    if (!viewReady || activeTab !== 'reader' || !jump || jump.bookHash !== book.hash || !view || !container) return;
    let cancelled = false;
    let navigating = false;
    let needsNavigation = true;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const overlays = new Set<Overlayer>();
    const key = `citation-${jump.nonce}`;
    const controller = new AbortController();
    const { signal } = controller;
    const isCurrent = () => !cancelled && useAppStore.getState().pendingCitationJump?.nonce === jump.nonce;
    const cleanup = () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
      cancelAnimationFrame(frame);
      controller.abort();
      observer.disconnect();
      for (const overlay of overlays) overlay.remove(key);
      if (citationCleanup.current === dismiss) citationCleanup.current = null;
    };
    const dismiss = () => {
      cleanup();
      if (useAppStore.getState().pendingCitationJump?.nonce === jump.nonce) clearCitationJump();
    };
    const draw = () => {
      const start = view.resolveCFI(jump.cfi);
      const end = jump.endCfi ? view.resolveCFI(jump.endCfi) : null;
      if (!start || (jump.endCfi && (!end || end.index !== start.index))) return;
      for (const content of view.renderer.getContents()) {
        if (content.index !== start.index || !content.overlayer) continue;
        const startRange = start.anchor(content.doc);
        const endRange = end?.anchor(content.doc);
        if (!startRange || (end && !endRange)) continue;
        const range = startRange.cloneRange();
        if (endRange) range.setEnd(endRange.endContainer, endRange.endOffset);
        // Point CFIs resolve to collapsed ranges. Join their DOM boundaries
        // without passing a parsed CFI back through the string-only resolver.
        if (range.collapsed) continue;
        content.overlayer.add(key, range, Overlayer.highlight, { color: '#00a8ff', opacity: 0.45, padding: 3, radius: 3 });
        overlays.add(content.overlayer);
      }
    };
    const schedule = () => {
      if (!isCurrent()) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { frame = 0; void show().catch((error: unknown) => {
        if (isCurrent()) useAppStore.getState().pushToast({ kind: 'error', title: '无法定位引用', detail: error instanceof Error ? error.message : String(error) });
      }); });
    };
    const show = async () => {
      if (!isCurrent() || document.hidden || !container.getBoundingClientRect().width || navigating) return;
      if (needsNavigation) {
        needsNavigation = false;
        navigating = true;
        try { await view.goTo(jump.cfi); } finally { navigating = false; }
        if (isCurrent()) schedule();
        return;
      }
      draw();
      if (timer === null) timer = setTimeout(dismiss, 6000);
    };
    const resume = () => {
      if (timer !== null) { clearTimeout(timer); timer = null; }
      needsNavigation = true;
      schedule();
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(container);
    // Overlay creation fires before the renderer attaches it. Draw next frame.
    view.addEventListener('create-overlay', schedule, { signal });
    view.renderer.addEventListener('stabilized', schedule, { signal });
    document.addEventListener('visibilitychange', resume, { signal });
    window.addEventListener('focus', resume, { signal });
    document.addEventListener('click', dismiss, { capture: true, signal });
    citationCleanup.current = dismiss;
    schedule();
    return cleanup;
  }, [pendingCitationJump, book.hash, viewReady, activeTab, clearCitationJump]);

  const saveAnnotation = async (type: 'highlight' | 'underline' | 'squiggly', color: AnnotationColor, note = '') => {
    if (!selection) return;
    const view = viewRef.current;
    const now = Date.now();
    const annotation: BookAnnotation = { id: `${book.hash}-${now}-${Math.random().toString(36).slice(2, 7)}`, bookHash: book.hash, type, cfi: selection.cfi, text: selection.text, note, color, chapterTitle: selection.chapterTitle, sectionIndex: selection.sectionIndex, createdAt: now, updatedAt: now };
    await upsertAnnotation(annotation);
    if (viewRef.current !== view) return;
    loadedAnnotations.current = [...loadedAnnotations.current, annotation];
    if (view) renderAnnotation(view, annotation);
    notifyAnnotations(loadedAnnotations.current);
    setSelection(null);
    setNoteEditor(null);
  };

  const saveNote = async () => {
    if (!noteEditor || noteEditor.bookHash !== book.hash) return;
    const view = viewRef.current;
    const updated = { ...noteEditor, updatedAt: Date.now() };
    await upsertAnnotation(updated);
    if (viewRef.current !== view) return;
    loadedAnnotations.current = loadedAnnotations.current.map((item) => item.id === updated.id ? updated : item);
    if (updated.type !== 'bookmark' && view) {
      await view.deleteAnnotation({ value: updated.cfi });
      renderAnnotation(view, updated);
    }
    notifyAnnotations(loadedAnnotations.current);
    setNoteEditor(null);
  };

  const removeNote = async () => {
    if (!noteEditor || noteEditor.bookHash !== book.hash) return;
    const view = viewRef.current;
    await deleteAnnotation(noteEditor.id);
    if (viewRef.current !== view) return;
    loadedAnnotations.current = loadedAnnotations.current.filter((item) => item.id !== noteEditor.id);
    if (view) {
      await view.deleteAnnotation({ value: noteEditor.cfi });
      for (const item of loadedAnnotations.current) {
        if (item.cfi === noteEditor.cfi && item.type !== 'bookmark') renderAnnotation(view, item);
      }
    }
    notifyAnnotations(loadedAnnotations.current);
    setNoteEditor(null);
  };

  return <div className="relative h-full min-h-0 w-full min-w-0 overflow-hidden"><div ref={host} className="h-full w-full" />{selection && <SelectionToolbar rect={selection.rect} text={selection.text} onAnnotate={(type, color, note) => void saveAnnotation(type, color, note)} onClose={() => setSelection(null)} onAskAi={() => { useAppStore.getState().askAiAboutSelection(book.hash, selection.text, selection.cfi); setSelection(null); }} />}{noteEditor && <form className="fixed bottom-5 right-5 z-[85] w-[min(340px,calc(100vw-2.5rem))] space-y-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 text-[var(--fg-primary)] shadow-xl" onSubmit={(event) => { event.preventDefault(); void saveNote(); }}><label className="block space-y-1.5 text-xs text-[var(--fg-secondary)]"><span>{noteEditor.type === 'bookmark' ? '书签备注' : '注释'}</span><textarea autoFocus aria-label="注释内容" value={noteEditor.note} onChange={(event) => setNoteEditor({ ...noteEditor, note: event.target.value })} className="min-h-24 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-sm text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]" /></label><div className="flex justify-between"><button type="button" onClick={() => void removeNote()} className="rounded-lg px-3 py-2 text-sm text-[var(--danger)] hover:bg-[var(--bg-elevated)]">删除</button><div className="flex gap-2"><button type="button" onClick={() => setNoteEditor(null)} className="rounded-lg border border-[var(--border-color)] px-3 py-2 text-sm hover:bg-[var(--bg-elevated)]">取消</button><button type="submit" className="rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)]">保存</button></div></div></form>}</div>;
});
