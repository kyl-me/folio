import { useEffect, useRef, useState } from 'react';
import { ALargeSmall } from 'lucide-react';
import { useSettingsStore } from '@/stores/settingsStore';
import { READER_THEMES, FONT_FAMILIES } from './ReaderThemes';
import type { FontFamilyId, ReaderSettings } from '@/types';

export function TypographyPopover() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const settings = useSettingsStore((state) => state.settings.reader);
  const update = useSettingsStore((state) => state.updateReaderSettings);
  const patch = (value: Partial<ReaderSettings>) => { void update(value); };

  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false); };
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', keydown);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', keydown); };
  }, [open]);

  const range = (label: string, value: number, min: number, max: number, step: number, onChange: (value: number) => void, suffix = '') => <label className="block space-y-1.5"><span className="flex justify-between text-xs text-[var(--fg-secondary)]"><span>{label}</span><span className="tabular-nums text-[var(--fg-muted)]">{value}{suffix}</span></span><input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} className="h-1.5 w-full cursor-pointer accent-[var(--accent)]" /></label>;
  const toggleClass = (active: boolean) => `rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${active ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--border-color)] text-[var(--fg-secondary)] hover:bg-[var(--bg-elevated)]'}`;

  return <div ref={root} className="relative"><button type="button" title="字体与版式" aria-label="字体与版式" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm transition-colors hover:bg-black/5 ${open ? 'bg-black/5' : ''}`}><ALargeSmall size={17} /><span className="text-xs">版式</span></button>{open && <div role="dialog" aria-label="阅读版式" className="absolute right-0 top-[calc(100%+0.5rem)] z-50 grid max-h-[min(78vh,760px)] w-[min(360px,calc(100vw-1.5rem))] gap-4 overflow-y-auto rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 text-[var(--fg-primary)] shadow-2xl">
    <section><h3 className="mb-2 text-xs font-semibold text-[var(--fg-secondary)]">阅读主题</h3><div className="grid grid-cols-6 gap-2">{READER_THEMES.map((theme) => <button key={theme.id} type="button" title={theme.label} aria-label={theme.label} aria-pressed={settings.theme === theme.id} onClick={() => patch({ theme: theme.id })} className={`flex flex-col items-center gap-1 rounded-lg p-1 text-[10px] text-[var(--fg-secondary)] ${settings.theme === theme.id ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg-surface)]' : 'hover:bg-[var(--bg-elevated)]'}`}><span className="size-7 rounded-full border" style={{ backgroundColor: theme.bg, borderColor: theme.border }} />{theme.label}</button>)}</div></section>
    <label className="block space-y-1.5 text-xs text-[var(--fg-secondary)]"><span>字体</span><select value={settings.fontFamily} onChange={(event) => patch({ fontFamily: event.target.value as FontFamilyId })} className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-sm text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]">{Object.entries(FONT_FAMILIES).map(([id, font]) => <option key={id} value={id}>{font.label}</option>)}</select></label>
    <section><h3 className="mb-2 text-xs text-[var(--fg-secondary)]">字号</h3><div className="flex items-center gap-2"><button type="button" aria-label="缩小字号" onClick={() => patch({ fontSize: Math.max(12, settings.fontSize - 1) })} className="size-8 rounded-lg border border-[var(--border-color)] hover:bg-[var(--bg-elevated)]">−</button><span className="min-w-14 text-center text-sm tabular-nums">{settings.fontSize}px</span><button type="button" aria-label="增大字号" onClick={() => patch({ fontSize: Math.min(32, settings.fontSize + 1) })} className="size-8 rounded-lg border border-[var(--border-color)] hover:bg-[var(--bg-elevated)]">＋</button><input aria-label="字号" type="range" min={12} max={32} value={settings.fontSize} onChange={(event) => patch({ fontSize: Number(event.target.value) })} className="ml-1 min-w-0 flex-1 accent-[var(--accent)]" /></div></section>
    {range('行距', settings.lineHeight, 1.2, 2.4, 0.1, (lineHeight) => patch({ lineHeight }), '')}
    {range('段落间距', settings.paragraphSpacing, 0, 2, 0.1, (paragraphSpacing) => patch({ paragraphSpacing }), 'em')}
    {range('左右页边距', settings.marginX, 16, 100, 4, (marginX) => patch({ marginX }), 'px')}
    {range('上下留白', settings.marginY, 12, 80, 4, (marginY) => patch({ marginY }), 'px')}
    {range('最大行宽', settings.maxInlineSize, 560, 1100, 20, (maxInlineSize) => patch({ maxInlineSize }), 'px')}
    <button type="button" aria-pressed={settings.justify} onClick={() => patch({ justify: !settings.justify })} className={`w-full ${toggleClass(settings.justify)}`}>两端对齐</button>
    <div className="grid grid-cols-2 gap-2"><div role="group" aria-label="阅读方式" className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--bg-app)] p-1"><button type="button" aria-pressed={settings.flow === 'paginated'} onClick={() => patch({ flow: 'paginated' })} className={toggleClass(settings.flow === 'paginated')}>翻页</button><button type="button" aria-pressed={settings.flow === 'scrolled'} onClick={() => patch({ flow: 'scrolled' })} className={toggleClass(settings.flow === 'scrolled')}>滚动</button></div><div role="group" aria-label="分栏" className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--bg-app)] p-1"><button type="button" aria-pressed={settings.columns === 1} onClick={() => patch({ columns: 1 })} className={toggleClass(settings.columns === 1)}>单栏</button><button type="button" aria-pressed={settings.columns === 2} onClick={() => patch({ columns: 2 })} className={toggleClass(settings.columns === 2)}>双栏</button></div></div>
  </div>}</div>;
}
