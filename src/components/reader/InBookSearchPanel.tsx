import { useEffect, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import type { BookSearchMatch } from '@/types';

interface InBookSearchPanelProps {
  onSearch: (query: string) => void;
  onClear: () => void;
  onNavigate: (cfi: string) => void;
  onClose: () => void;
  matches: BookSearchMatch[];
  searching: boolean;
}

export function InBookSearchPanel({ onSearch, onClear, onNavigate, onClose, matches, searching }: InBookSearchPanelProps) {
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const clearRef = useRef(onClear);
  clearRef.current = onClear;
  // Closing the panel removes the search highlights from the page.
  useEffect(() => () => clearRef.current(), []);

  const submit = () => {
    const value = query.trim();
    if (!value) { clear(); return; }
    setSubmitted(value);
    onSearch(value);
  };
  const clear = () => {
    setQuery('');
    setSubmitted('');
    onClear();
    inputRef.current?.focus();
  };
  const highlightExcerpt = (excerpt: string) => {
    if (!submitted) return excerpt;
    const escaped = submitted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = excerpt.split(new RegExp(`(${escaped})`, 'ig'));
    return parts.map((part, index) => part.toLocaleLowerCase() === submitted.toLocaleLowerCase() ? <mark key={index} className="rounded-sm bg-[var(--warning)]/35 px-0.5 text-inherit">{part}</mark> : part);
  };
  const hasState = Boolean(query || submitted || matches.length || searching);

  return <section className="flex h-full min-h-0 flex-col bg-[var(--bg-surface)] text-[var(--fg-primary)]">
    <div className="flex items-center justify-between px-3 pt-3"><h2 className="text-sm font-semibold">书内搜索</h2><button type="button" title="关闭搜索" aria-label="关闭搜索" onClick={onClose} className="rounded-md p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]"><X size={16} /></button></div>
    <form className="border-b border-[var(--border-color)] p-3" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <div className="flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-2.5 focus-within:border-[var(--accent)]">
        <Search size={15} className="shrink-0 text-[var(--fg-muted)]" />
        <input ref={inputRef} autoFocus value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape' && hasState) { event.preventDefault(); event.stopPropagation(); clear(); } }} placeholder="输入关键词后按 Enter" aria-label="搜索书内文字" className="min-w-0 flex-1 bg-transparent py-2 text-sm text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)]" />
        {hasState && <button type="button" title="清除搜索" aria-label="清除搜索" onClick={clear} className="grid size-6 shrink-0 place-items-center rounded-full text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]"><X size={14} /></button>}
      </div>
    </form>
    <div className="flex items-center justify-between px-3 py-2 text-xs text-[var(--fg-muted)]"><span className="inline-flex items-center gap-1.5">{searching && <Loader2 size={12} className="animate-spin" />}{searching ? '正在搜索…' : submitted ? `“${submitted}”` : '搜索结果'}</span><span>{matches.length} 条匹配</span></div>
    <div className="min-h-0 flex-1 overflow-y-auto">{matches.length ? matches.map((match, index) => <button key={`${match.cfi}-${index}`} type="button" onClick={() => onNavigate(match.cfi)} className="block w-full border-t border-[var(--border-color)] px-3 py-3 text-left transition-colors hover:bg-[var(--bg-elevated)]"><span className="mb-1 block truncate text-xs text-[var(--fg-muted)]">{match.chapterTitle || '正文'}</span><span className="text-sm leading-relaxed">{highlightExcerpt(match.excerpt)}</span></button>) : <div className="grid h-full place-content-center justify-items-center gap-2 p-6 text-center text-sm text-[var(--fg-muted)]"><Search size={24} /><p>{searching ? '正在查找匹配内容…' : submitted ? '没有找到匹配内容' : '输入关键词搜索本书'}</p></div>}</div>
  </section>;
}
