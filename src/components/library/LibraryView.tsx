import { useEffect, useMemo, useState } from 'react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { Search, Plus, FolderSearch, LayoutGrid, List, BookOpen, Upload, Loader2, Library, Trash2 } from 'lucide-react';
import type { Book, ReadingStatus } from '@/types';
import { useLibraryStore } from '@/stores/libraryStore';
import { useAppStore } from '@/stores/appStore';
import { formatError, isTauriRuntime, pickBookFiles } from '@/services/tauri';
import { BookCard } from './BookCard';
import { BookDetailModal, ModalFrame, fieldClass, primaryButtonClass, secondaryButtonClass } from './BookDetailModal';
import { AddToKbModal } from './AddToKbModal';
import { ScanFolderModal } from './ScanFolderModal';

type SortBy = 'recent' | 'added' | 'title' | 'progress';
type LibraryModal = { type: 'edit' | 'kb' | 'delete'; book: Book } | { type: 'scan' } | null;
const formats = ['全部', 'EPUB', 'PDF', 'MOBI', 'TXT', 'MD', 'HTML', '其他'];
const statuses: { value: ReadingStatus | ''; label: string }[] = [{ value: '', label: '全部' }, { value: 'unread', label: '未读' }, { value: 'reading', label: '在读' }, { value: 'finished', label: '已读' }];

async function importPaths(paths: string[]) {
  if (paths.length === 0) return;
  try {
    const results = await useLibraryStore.getState().importFromPaths(paths);
    const duplicates = results.filter((result) => result.duplicate).length;
    useAppStore.getState().pushToast({ kind: 'success', title: '导入完成', detail: `新增 ${results.length - duplicates} 本，重复 ${duplicates} 本` });
  } catch (err) { useAppStore.getState().pushToast({ kind: 'error', title: '导入失败', detail: formatError(err) }); }
}

export function LibraryView() {
  const books = useLibraryStore((s) => s.books);
  const loading = useLibraryStore((s) => s.loading);
  const importing = useLibraryStore((s) => s.importing);
  const [query, setQuery] = useState('');
  const [format, setFormat] = useState('全部');
  const [status, setStatus] = useState<ReadingStatus | ''>('');
  const [sort, setSort] = useState<SortBy>('recent');
  const [list, setList] = useState(false);
  const [modal, setModal] = useState<LibraryModal>(null);
  const [dragging, setDragging] = useState(false);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === 'enter' || event.payload.type === 'over') setDragging(true);
      if (event.payload.type === 'leave') setDragging(false);
      if (event.payload.type === 'drop') {
        setDragging(false);
        if (useLibraryStore.getState().importing) return;
        void importPaths(event.payload.paths);
      }
    }).then((stop) => { if (disposed) stop(); else unlisten = stop; }).catch((err: unknown) => useAppStore.getState().pushToast({ kind: 'error', title: '拖放导入不可用', detail: formatError(err) }));
    return () => { disposed = true; unlisten?.(); };
  }, []);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return books.filter((book) => {
      const matchesText = !needle || `${book.title} ${book.author} ${book.tags.join(' ')}`.toLocaleLowerCase().includes(needle);
      const matchesFormat = format === '全部' || (format === '其他' ? !['EPUB', 'PDF', 'MOBI', 'TXT', 'MD', 'HTML'].includes(book.format) : book.format === format);
      return matchesText && matchesFormat && (!status || book.status === status);
    }).sort((a, b) => {
      if (sort === 'added') return b.addedAt - a.addedAt;
      if (sort === 'title') return a.title.localeCompare(b.title, 'zh-CN');
      if (sort === 'progress') return b.progress - a.progress;
      return (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || b.addedAt - a.addedAt;
    });
  }, [books, format, query, sort, status]);
  async function pickFiles() {
    try { await importPaths(await pickBookFiles()); }
    catch (err) { useAppStore.getState().pushToast({ kind: 'error', title: '打开文件失败', detail: formatError(err) }); }
  }
  async function deleteSelectedBook(book: Book) {
    setDeleting(true);
    try {
      await useLibraryStore.getState().removeBook(book.hash);
      useAppStore.getState().closeBookTab(book.hash);
      useAppStore.getState().pushToast({ kind: 'success', title: '书籍已删除' });
      setModal(null);
    } catch (err) { useAppStore.getState().pushToast({ kind: 'error', title: '删除失败', detail: formatError(err) }); }
    finally { setDeleting(false); }
  }
  const pill = (active: boolean) => `rounded-md px-3 py-1.5 text-xs transition-colors ${active ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-elevated)]'}`;
  return <section className="relative flex min-h-0 min-w-0 flex-1 flex-col">
    <header className="shrink-0 border-b border-[var(--border-color)] bg-[var(--bg-surface)] px-7 pb-4 pt-6">
      <div className="flex flex-wrap items-center gap-4"><div className="mr-auto flex items-baseline gap-3"><h1 className="text-xl font-semibold tracking-tight">我的书库</h1><span className="text-xs text-[var(--fg-muted)]">{books.length} 本书</span></div>
        <label className="relative w-60"><Search size={16} className="pointer-events-none absolute left-3 top-2.5 text-[var(--fg-muted)]" /><input type="search" aria-label="搜索书名、作者或标签" placeholder="搜索书名、作者、标签" value={query} onChange={(e) => setQuery(e.target.value)} className={`${fieldClass} pl-9`} /></label>
        <button disabled={importing} onClick={() => setModal({ type: 'scan' })} className={secondaryButtonClass}><FolderSearch size={16} />扫描文件夹</button><button disabled={importing} onClick={() => { void pickFiles(); }} className={primaryButtonClass}>{importing ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}导入书籍</button>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3"><div role="group" aria-label="文件格式" className="flex flex-wrap gap-0.5">{formats.map((item) => <button key={item} onClick={() => setFormat(item)} aria-pressed={format === item} className={pill(format === item)}>{item}</button>)}</div>
        <span className="h-4 w-px bg-[var(--border-color)]" /><div role="group" aria-label="阅读状态" className="flex gap-0.5">{statuses.map((item) => <button key={item.value} onClick={() => setStatus(item.value)} aria-pressed={status === item.value} className={pill(status === item.value)}>{item.label}</button>)}</div>
        <div className="ml-auto flex items-center gap-3"><select aria-label="书籍排序" value={sort} onChange={(e) => setSort(e.target.value as SortBy)} className="bg-transparent py-1.5 text-xs text-[var(--fg-secondary)] outline-none"><option value="recent">最近阅读</option><option value="added">最近添加</option><option value="title">书名</option><option value="progress">阅读进度</option></select><div className="flex rounded-lg border border-[var(--border-color)] p-0.5"><button aria-label="封面网格" title="封面网格" aria-pressed={!list} onClick={() => setList(false)} className={`rounded-md p-1.5 ${!list ? 'bg-[var(--bg-elevated)] text-[var(--accent)]' : 'text-[var(--fg-muted)]'}`}><LayoutGrid size={15} /></button><button aria-label="列表" title="列表" aria-pressed={list} onClick={() => setList(true)} className={`rounded-md p-1.5 ${list ? 'bg-[var(--bg-elevated)] text-[var(--accent)]' : 'text-[var(--fg-muted)]'}`}><List size={15} /></button></div></div>
      </div>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto p-7">
      {loading ? <div className="flex h-full items-center justify-center gap-2 text-sm text-[var(--fg-muted)]"><Loader2 size={18} className="animate-spin" />正在加载书库…</div> : books.length === 0 ? <div className="flex h-full min-h-90 flex-col items-center justify-center text-center"><div className="mb-6 flex size-20 items-center justify-center rounded-3xl bg-[var(--accent-soft)] text-[var(--accent)]"><BookOpen size={36} strokeWidth={1.4} /></div><h2 className="text-2xl font-semibold tracking-tight">让好书，触手可及</h2><p className="mt-3 text-sm text-[var(--fg-secondary)]">拖入电子书，开启你的本地阅读与知识收藏。</p><p className="mt-2 text-xs tracking-wide text-[var(--fg-muted)]">EPUB · PDF · MOBI · AZW3 · FB2 · CBZ · TXT</p><button disabled={importing} onClick={() => { void pickFiles(); }} className={`${primaryButtonClass} mt-7`}>{importing ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}导入第一本书</button><button disabled={importing} onClick={() => setModal({ type: 'scan' })} className="mt-4 text-xs text-[var(--fg-muted)] hover:text-[var(--accent)]">或扫描已有的电子书文件夹</button></div> : filtered.length === 0 ? <div className="flex h-full min-h-60 flex-col items-center justify-center text-[var(--fg-muted)]"><Library size={32} strokeWidth={1.4} /><p className="mt-4 text-sm">没有找到符合条件的书籍</p><button className="mt-3 text-xs text-[var(--accent)]" onClick={() => { setQuery(''); setFormat('全部'); setStatus(''); }}>清除筛选</button></div> : <div className={list ? 'space-y-3' : 'grid grid-cols-[repeat(auto-fill,minmax(145px,1fr))] gap-x-6 gap-y-8 xl:grid-cols-[repeat(auto-fill,minmax(165px,1fr))]'}>{filtered.map((book) => <BookCard key={book.hash} book={book} list={list} onRead={() => useAppStore.getState().openBook(book.hash)} onAddToKb={() => setModal({ type: 'kb', book })} onEdit={() => setModal({ type: 'edit', book })} onDelete={() => setModal({ type: 'delete', book })} />)}</div>}
    </div>
    {dragging && <div className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg-surface)]/95 text-[var(--accent)]"><Upload size={40} /><p className="text-lg font-medium">松开以导入书籍</p></div>}
    {modal?.type === 'edit' && <BookDetailModal book={modal.book} onClose={() => setModal(null)} />}
    {modal?.type === 'kb' && <AddToKbModal book={modal.book} onClose={() => setModal(null)} />}
    {modal?.type === 'scan' && <ScanFolderModal onClose={() => setModal(null)} />}
    {modal?.type === 'delete' && <ModalFrame title="删除书籍" onClose={() => { if (!deleting) setModal(null); }}><p className="text-sm leading-relaxed">确定删除《{modal.book.title}》？书库中的文件、阅读进度、笔记与关联索引将被移除。</p><div className="mt-6 flex justify-end gap-2"><button disabled={deleting} className={secondaryButtonClass} onClick={() => setModal(null)}>取消</button><button disabled={deleting} onClick={() => { void deleteSelectedBook(modal.book); }} className="inline-flex items-center gap-2 rounded-lg bg-[var(--danger)] px-4 py-2 text-sm text-white disabled:opacity-50">{deleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}删除</button></div></ModalFrame>}
  </section>;
}
