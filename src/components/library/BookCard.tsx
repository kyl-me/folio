import { useEffect, useRef } from 'react';
import { BookOpen, Database, Pencil, Trash2 } from 'lucide-react';
import type { Book } from '@/types';
import { useLibraryStore } from '@/stores/libraryStore';

const palettes = [
  'linear-gradient(150deg, #345567, #18323e)',
  'linear-gradient(150deg, #9a7151, #50352d)',
  'linear-gradient(150deg, #64765b, #2b4035)',
  'linear-gradient(150deg, #8a6b85, #46374c)',
  'linear-gradient(150deg, #697a96, #303e59)',
  'linear-gradient(150deg, #b19057, #665331)',
];
const statusLabels = { unread: '未读', reading: '在读', finished: '已读' };

interface BookCardProps {
  book: Book;
  list?: boolean;
  onRead: () => void;
  onAddToKb: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function BookCard({ book, list = false, onRead, onAddToKb, onEdit, onDelete }: BookCardProps) {
  const cover = useLibraryStore((s) => s.coverUrls[book.hash]);
  const coverRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const node = coverRef.current;
    if (!node || !book.hasCover || cover !== undefined) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        void useLibraryStore.getState().ensureCoverLoaded(book.hash).catch(() => { /* The typographic cover remains available. */ });
      }
    }, { rootMargin: '200px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [book.hash, book.hasCover, cover]);
  const palette = palettes[Array.from(book.hash).reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % palettes.length];
  const progress = Math.min(100, Math.max(0, book.progress * 100));
  const actions = [
    { label: '阅读', icon: BookOpen, action: onRead },
    { label: '加入知识库', icon: Database, action: onAddToKb },
    { label: '编辑信息', icon: Pencil, action: onEdit },
    { label: '删除', icon: Trash2, action: onDelete },
  ];
  return <article className={`group min-w-0 ${list ? 'flex items-center gap-5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3' : ''}`}>
    <div className={`relative shrink-0 ${list ? 'w-16' : ''}`}>
      <button ref={coverRef} aria-label={`阅读《${book.title}》`} onClick={onRead} className="relative block aspect-[2/3] w-full overflow-hidden rounded-lg text-left shadow-md transition-transform group-hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]" style={{ background: palette }}>
        {(cover || book.coverUrl) ? <img src={cover || book.coverUrl} alt={`${book.title}封面`} loading="lazy" className="h-full w-full object-cover" /> : <div className={`flex h-full flex-col justify-between text-white ${list ? 'p-2' : 'p-5'}`}>
          <span className={`${list ? 'text-[8px]' : 'text-[11px]'} tracking-wider text-white/65`}>{book.author || '佚名'}</span>
          <span className={`line-clamp-5 font-serif leading-snug ${list ? 'text-xs' : 'text-xl xl:text-2xl'}`}>{book.title}</span>
          <span className={`${list ? 'text-[7px]' : 'text-[10px]'} w-fit rounded border border-white/30 px-1.5 py-0.5 tracking-widest text-white/75`}>{book.format}</span>
        </div>}
        <span className="absolute inset-x-0 bottom-0 h-1 bg-black/15"><span className="block h-full bg-[var(--accent)]" style={{ width: `${progress}%` }} /></span>
      </button>
      {!list && <div className="absolute inset-x-2 bottom-3 flex justify-center gap-1 rounded-lg bg-[var(--bg-surface)]/95 p-1 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        {actions.map(({ label, icon: Icon, action }) => <button key={label} title={label} aria-label={`${label}《${book.title}》`} onClick={action} className={`rounded-md p-2 hover:bg-[var(--bg-elevated)] ${label === '删除' ? 'text-[var(--danger)]' : 'text-[var(--fg-secondary)]'}`}><Icon size={15} /></button>)}
      </div>}
    </div>
    <div className={list ? 'min-w-0 flex-1' : 'mt-3'}>
      <button onClick={onRead} title={book.title} className="block max-w-full truncate text-left text-sm font-semibold hover:text-[var(--accent)]">{book.title}</button>
      <p className="mt-1 truncate text-xs text-[var(--fg-muted)]">{book.author || '佚名'}{list && ` · ${book.format}`}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
        <span className={`rounded px-1.5 py-0.5 ${book.status === 'reading' ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'}`}>{statusLabels[book.status]}</span>
        {book.progress > 0 && <span className="text-[var(--fg-muted)]">{Math.round(progress)}%</span>}
        {book.tags.slice(0, list ? 5 : 2).map((tag) => <span key={tag} className="max-w-24 truncate rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[var(--fg-muted)]">{tag}</span>)}
      </div>
    </div>
    {list && <div className="flex shrink-0 flex-wrap justify-end gap-1">{actions.map(({ label, icon: Icon, action }) => <button key={label} title={label} aria-label={`${label}《${book.title}》`} onClick={action} className={`rounded-lg p-2 hover:bg-[var(--bg-elevated)] ${label === '删除' ? 'text-[var(--danger)]' : 'text-[var(--fg-secondary)]'}`}><Icon size={17} /></button>)}</div>}
  </article>;
}
