import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ListTree } from 'lucide-react';
import type { TocItem } from '@/types';

export function TocPanel({ items, activeChapter, onNavigate }: { items: TocItem[]; activeChapter: string; onNavigate: (href: string) => void }) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filtered = useMemo(() => {
    const filter = (list: TocItem[]): TocItem[] => list.flatMap((item) => {
      const subitems = item.subitems ? filter(item.subitems) : [];
      return item.label.toLocaleLowerCase().includes(normalizedQuery) || subitems.length > 0 ? [{ ...item, subitems }] : [];
    });
    return normalizedQuery ? filter(items) : items;
  }, [items, normalizedQuery]);

  const render = (list: TocItem[], depth = 0) => list.map((item) => {
    const hasChildren = !!item.subitems?.length;
    const expanded = normalizedQuery.length > 0 || !collapsed.has(item.id);
    const active = item.label === activeChapter;
    return <div key={item.id}><div className="flex items-center"><button type="button" aria-label={`${expanded ? '折叠' : '展开'}${item.label}`} aria-expanded={expanded} disabled={!hasChildren} onClick={() => setCollapsed((current) => { const next = new Set(current); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next; })} className="flex size-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] disabled:invisible">{expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button><button type="button" onClick={() => onNavigate(item.href)} title={item.label} className={`min-w-0 flex-1 truncate rounded-r-lg border-l-2 py-2 pr-2 text-left text-sm transition-colors ${active ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]' : 'border-transparent text-[var(--fg-primary)] hover:bg-[var(--bg-elevated)]'}`} style={{ paddingLeft: 8 + depth * 10 }}>{item.label}</button></div>{hasChildren && expanded ? render(item.subitems ?? [], depth + 1) : null}</div>;
  });

  return <section className="flex h-full min-h-0 flex-col bg-[var(--bg-surface)] text-[var(--fg-primary)]"><div className="border-b border-[var(--border-color)] p-3"><label className="sr-only" htmlFor="reader-toc-search">搜索目录</label><input id="reader-toc-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索目录" className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-sm text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] focus:border-[var(--accent)]" /></div><div className="min-h-0 flex-1 overflow-y-auto p-2">{filtered.length ? render(filtered) : <div className="flex h-full flex-col items-center justify-center gap-2 px-5 text-center text-sm text-[var(--fg-muted)]"><ListTree size={25} /><p>{items.length ? '没有匹配的章节' : '本书没有目录'}</p></div>}</div></section>;
}
