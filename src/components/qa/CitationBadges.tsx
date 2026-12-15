import { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChevronDown, ExternalLink } from 'lucide-react';
import type { QaCitation } from '@/types';
import { useAppStore } from '@/stores/appStore';

interface CitationBadgesProps { content: string; citations: QaCitation[]; }
export function CitationBadges({ content, citations }: CitationBadgesProps) {
  const jumpToCitation = useAppStore((state) => state.jumpToCitation);
  const [showSources, setShowSources] = useState(true);
  const markdown = useMemo(() => content.replace(/\[(\d+)\](?!\()/g, (label, id: string) =>
    citations.some(item => String(item.index) === id) ? `${label}(#folio-citation-${id})` : label), [content, citations]);
  const openCitation = (index: number) => {
    const citation = citations.find((item) => item.index === index);
    if (citation) jumpToCitation({ bookHash: citation.bookHash, cfi: citation.startCfi, endCfi: citation.endCfi, quote: citation.excerpt.slice(0, 160), chapterTitle: citation.chapterTitle });
  };
  return <div className="space-y-3"><div className="prose-chat text-sm leading-7 text-[var(--fg-primary)]"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children, ...props }) => { if (href?.startsWith('#folio-citation-')) { const index = Number(href.slice('#folio-citation-'.length)); if (!citations.some(item => item.index === index)) return <>{children}</>; return <button type="button" onClick={() => openCitation(index)} className="mx-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 align-baseline text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white">[{children}]</button>; } return <a href={href} target="_blank" rel="noreferrer" {...props}>{children}</a>; } }}>{markdown}</ReactMarkdown></div>{citations.length > 0 && <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-app)]"><button onClick={() => setShowSources((value) => !value)} className="flex w-full items-center gap-2 px-3 py-2 text-xs font-medium text-[var(--fg-secondary)]"><ChevronDown size={14} className={`transition ${showSources ? '' : '-rotate-90'}`} />引用来源（{citations.length}）</button>{showSources && <div className="space-y-2 border-t border-[var(--border-color)] p-2">{citations.map((citation) => <div key={`${citation.index}-${citation.chunkId}`} className="rounded-lg bg-[var(--bg-surface)] p-3"><div className="flex items-center gap-2 text-xs"><span className="rounded-full bg-[var(--accent)] px-1.5 py-0.5 font-semibold text-white">[{citation.index}]</span><span className="font-medium text-[var(--fg-primary)]">{citation.bookTitle}</span><span className="truncate text-[var(--fg-muted)]">{citation.chapterTitle}</span><span className="ml-auto text-[var(--fg-muted)]">相似度 {citation.score.toFixed(3)}</span></div><p className="mt-2 line-clamp-3 text-xs leading-5 text-[var(--fg-secondary)]">{citation.excerpt}</p><button onClick={() => openCitation(citation.index)} className="mt-2 inline-flex items-center gap-1 text-xs text-[var(--accent)]"><ExternalLink size={12} />定位原文</button></div>)}</div>}</div>}</div>;
}
