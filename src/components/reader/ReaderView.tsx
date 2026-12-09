import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Bookmark, Library, MessagesSquare, PanelLeft, Plus, Search, StickyNote, X } from 'lucide-react';
import type { Book, BookAnnotation, BookSearchMatch, ReadingProgress, TocItem } from '@/types';
import { useAppStore } from '@/stores/appStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { deleteAnnotation, listAnnotations, upsertAnnotation } from '@/services/tauri';
import { useSettingsStore } from '@/stores/settingsStore';
import { ReaderAiPanel } from '@/components/qa/ReaderAiPanel';
import { FoliateViewer, type FoliateViewerHandle } from './FoliateViewer';
import { TypographyPopover } from './TypographyPopover';
import { TocPanel } from './TocPanel';
import { AnnotationsPanel } from './AnnotationsPanel';
import { InBookSearchPanel } from './InBookSearchPanel';
import { getReaderTheme } from './ReaderThemes';

const iconButtonClass = 'inline-flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-[var(--accent)]';

export function ReaderView() {
  const books = useLibraryStore((state) => state.books);
  const loadBooks = useLibraryStore((state) => state.loadBooks);
  const openBookHashes = useAppStore((state) => state.openBookHashes);
  const activeBookHash = useAppStore((state) => state.activeBookHash);
  const activeBook = books.find((book) => book.hash === activeBookHash) ?? null;
  const sidePanel = useAppStore((state) => state.readerSidePanel);
  const setSidePanel = useAppStore((state) => state.setReaderSidePanel);
  const setActiveTab = useAppStore((state) => state.setActiveTab);
  const setActiveBookHash = useAppStore((state) => state.setActiveBookHash);
  const [progress, setProgress] = useState<ReadingProgress | null>(null);
  const [chapter, setChapter] = useState('');
  const [fraction, setFraction] = useState(0);
  const [scrubValue, setScrubValue] = useState<number | null>(null);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [annotations, setAnnotations] = useState<BookAnnotation[]>([]);
  const [matches, setMatches] = useState<BookSearchMatch[]>([]);
  const [searching, setSearching] = useState(false);
  const [bookmark, setBookmark] = useState<BookAnnotation | null>(null);
  const viewer = useRef<FoliateViewerHandle>(null);
  const readerSettings = useSettingsStore((state) => state.settings.reader);
  const settings = useMemo(() => getReaderTheme(readerSettings.theme), [readerSettings.theme]);
  const refreshAnnotations = useCallback(async () => { if (activeBookHash) setAnnotations(await listAnnotations(activeBookHash)); }, [activeBookHash]);

  useEffect(() => { void loadBooks().catch(() => undefined); }, [loadBooks]);
  useEffect(() => {
    if (!activeBook) { setProgress(null); setAnnotations([]); setToc([]); setFraction(0); return; }
    setProgress(null); setToc([]); setMatches([]); setBookmark(null); setFraction(0);
    void refreshAnnotations();
  }, [activeBook?.hash, refreshAnnotations]);

  const setReaderToc = (items: TocItem[]) => setToc(items);
  const applyAnnotationUpdate = async (annotation: BookAnnotation) => {
    await upsertAnnotation(annotation);
    setAnnotations((current) => current.map((item) => item.id === annotation.id ? annotation : item));
    viewer.current?.addOrUpdateAnnotation(annotation);
  };
  const applyAnnotationDelete = async (annotation: BookAnnotation) => {
    await deleteAnnotation(annotation.id);
    setAnnotations((current) => current.filter((item) => item.id !== annotation.id));
    viewer.current?.removeAnnotation(annotation);
  };
  const toggleBookmark = async () => {
    if (!activeBook || !progress) return;
    const existing = annotations.find((item) => item.type === 'bookmark' && item.cfi === progress.cfi);
    if (existing) await applyAnnotationDelete(existing);
    else {
      const now = Date.now();
      const item: BookAnnotation = { id: `${activeBook.hash}-bookmark-${now}`, bookHash: activeBook.hash, type: 'bookmark', cfi: progress.cfi, text: '', note: '', color: 'yellow', chapterTitle: chapter, sectionIndex: progress.sectionIndex, createdAt: now, updatedAt: now };
      await upsertAnnotation(item);
      setAnnotations((current) => [...current, item]);
      viewer.current?.addOrUpdateAnnotation(item);
    }
    useAppStore.getState().pushToast({ kind: 'success', title: existing ? '已移除书签' : '已添加书签' });
  };

  useEffect(() => { setBookmark(annotations.find((item) => item.type === 'bookmark' && item.cfi === progress?.cfi) ?? null); }, [annotations, progress?.cfi]);

  if (!activeBook) return <div className="grid h-full w-full place-items-center bg-[var(--bg-app)] text-[var(--fg-primary)]"><div className="flex max-w-sm flex-col items-center text-center"><span className="mb-5 grid size-16 place-items-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]"><BookOpen size={34} /></span><h2 className="text-lg font-semibold">开始阅读</h2><p className="mt-2 text-sm leading-relaxed text-[var(--fg-muted)]">打开一本书，继续你的阅读。</p><button type="button" onClick={() => setActiveTab('library')} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--accent-hover)]"><Library size={17} />前往书库</button></div></div>;

  const panelButton = (id: 'toc' | 'annotations' | 'search' | 'ai', label: string, Icon: typeof Search) => <button type="button" title={label} aria-pressed={sidePanel === id} onClick={() => setSidePanel(sidePanel === id ? 'none' : id)} className={`${iconButtonClass} ${sidePanel === id ? 'bg-black/5 text-[var(--accent)]' : ''}`}><Icon size={16} /><span>{label}</span></button>;
  return <div className="flex h-full w-full min-h-0 min-w-0 flex-1 flex-col" style={{ backgroundColor: settings.bg, color: settings.fg }}>
    {openBookHashes.length > 0 && <div className="flex min-h-10 shrink-0 items-center gap-1 overflow-x-auto border-b px-2" style={{ borderColor: settings.border, backgroundColor: settings.surface }}>{openBookHashes.map((hash) => { const book = books.find((item) => item.hash === hash); return book ? <div key={hash} className={`flex shrink-0 items-center rounded-lg ${hash === activeBookHash ? 'shadow-sm' : ''}`} style={{ backgroundColor: hash === activeBookHash ? settings.bg : 'transparent' }}><button type="button" onClick={() => setActiveBookHash(hash)} title={book.title} className="max-w-52 truncate px-3 py-2 text-xs font-medium">{book.title}</button><button type="button" aria-label={`关闭 ${book.title}`} onClick={() => useAppStore.getState().closeBookTab(hash)} className="rounded-md p-1.5 opacity-60 hover:bg-black/5 hover:opacity-100"><X size={13} /></button></div> : null; })}<button type="button" onClick={() => setActiveTab('library')} className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs opacity-75 hover:bg-black/5 hover:opacity-100"><Plus size={14} />书库</button></div>}

    <header className="z-10 flex min-h-14 shrink-0 items-center gap-1 border-b px-3" style={{ borderColor: settings.border, backgroundColor: settings.bg, color: settings.fg }}><button type="button" title="返回书库" onClick={() => setActiveTab('library')} className={iconButtonClass}><ArrowLeft size={17} /><span>书库</span></button><div className="min-w-0 flex-1 px-2"><strong className="block truncate text-sm font-semibold">{activeBook.title}</strong><span className="block truncate text-[11px] opacity-65">{chapter || '正在阅读'}</span></div><div className="flex shrink-0 items-center gap-0.5">{panelButton('toc', '目录', PanelLeft)}{panelButton('annotations', '笔记', StickyNote)}{panelButton('search', '书内搜索', Search)}{panelButton('ai', 'AI 问答', MessagesSquare)}<button type="button" title={bookmark ? '移除当前书签' : '添加当前书签'} aria-pressed={!!bookmark} onClick={() => void toggleBookmark()} className={`${iconButtonClass} ${bookmark ? 'text-[var(--accent)]' : ''}`}><Bookmark size={16} fill={bookmark ? 'currentColor' : 'none'} /></button><TypographyPopover /><button type="button" title={readerSettings.columns === 2 ? '切换为单栏' : '切换为双栏'} aria-pressed={readerSettings.columns === 2} onClick={() => void useSettingsStore.getState().updateReaderSettings({ columns: readerSettings.columns === 2 ? 1 : 2 })} className={`${iconButtonClass} hidden sm:inline-flex`}>{readerSettings.columns === 2 ? '双栏' : '单栏'}</button></div></header>
    <main className="flex min-h-0 flex-1 overflow-hidden">
      {sidePanel === 'toc' || sidePanel === 'annotations' || sidePanel === 'search' ? <aside className="z-10 w-[min(300px,35vw)] shrink-0 border-r border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--fg-primary)]">{sidePanel === 'toc' ? <TocPanel items={toc} activeChapter={chapter} onNavigate={(href) => viewer.current?.goTo(href)} /> : sidePanel === 'annotations' ? <AnnotationsPanel book={activeBook} annotations={annotations} onNavigate={(cfi) => viewer.current?.goTo(cfi)} onUpdate={applyAnnotationUpdate} onDelete={(annotation) => void applyAnnotationDelete(annotation)} /> : <InBookSearchPanel onSearch={(query) => viewer.current?.search(query)} onClear={() => viewer.current?.clearSearch()} onClose={() => setSidePanel('none')} onNavigate={(cfi) => viewer.current?.goTo(cfi)} matches={matches} searching={searching} />}</aside> : null}
      <div className="group relative min-h-0 min-w-0 flex-1"><FoliateViewer ref={viewer} book={activeBook} onProgress={(value) => { setProgress(value); setFraction(value.fraction); }} onChapter={setChapter} onSearchResults={(value, active) => { setMatches(value); setSearching(active); }} onToc={setReaderToc} onAnnotationsChange={setAnnotations} /><button type="button" aria-label="上一页" onClick={() => viewer.current?.prev()} className="pointer-events-none absolute left-2 top-1/2 z-10 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-[var(--bg-surface)]/80 text-[var(--fg-primary)] opacity-0 shadow-md transition-opacity group-hover:pointer-events-auto group-hover:opacity-75 focus:pointer-events-auto focus:opacity-100"><ArrowLeft size={19} /></button><button type="button" aria-label="下一页" onClick={() => viewer.current?.next()} className="pointer-events-none absolute right-2 top-1/2 z-10 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-[var(--bg-surface)]/80 text-[var(--fg-primary)] opacity-0 shadow-md transition-opacity group-hover:pointer-events-auto group-hover:opacity-75 focus:pointer-events-auto focus:opacity-100"><ArrowRight size={19} /></button></div>
      {sidePanel === 'ai' && <aside className="w-[min(400px,42vw)] shrink-0 border-l border-[var(--border-color)]"><ReaderAiPanel key={activeBook.hash} book={activeBook} progress={progress} onClose={() => setSidePanel('none')} /></aside>}
    </main>
    <footer className="flex min-h-12 shrink-0 items-center gap-3 border-t px-3 py-2" style={{ borderColor: settings.border, backgroundColor: settings.surface, color: settings.fg }}><button type="button" aria-label="上一页" onClick={() => viewer.current?.prev()} className="rounded-lg p-1.5 opacity-75 hover:bg-black/5 hover:opacity-100"><ArrowLeft size={17} /></button><span className="hidden max-w-52 truncate text-xs opacity-70 sm:block">{chapter || activeBook.title}</span><input aria-label="阅读进度" type="range" min={0} max={100} step={0.1} value={scrubValue ?? Math.round(fraction * 1000) / 10} onPointerDown={(event) => setScrubValue(Number(event.currentTarget.value))} onChange={(event) => { const value = Number(event.target.value); setScrubValue(value); viewer.current?.goToFraction(value / 100); }} onPointerUp={() => setScrubValue(null)} onKeyUp={() => setScrubValue(null)} className="h-1.5 min-w-12 flex-1 cursor-pointer accent-[var(--accent)]" /><button type="button" aria-label="下一页" onClick={() => viewer.current?.next()} className="rounded-lg p-1.5 opacity-75 hover:bg-black/5 hover:opacity-100"><ArrowRight size={17} /></button><span className="min-w-12 text-right text-xs tabular-nums opacity-75">{progress?.page && progress.totalPages ? `${progress.page}/${progress.totalPages} · ` : ''}{Math.round(fraction * 100)}%</span></footer>
  </div>;
}
