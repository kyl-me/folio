import { BookOpen, Library, Database, MessagesSquare, Settings, Sun, Moon } from 'lucide-react';
import { useAppStore } from '@/stores/appStore';
import type { NavTab } from '@/stores/appStore';
import { useKnowledgeStore } from '@/stores/knowledgeStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { formatError } from '@/services/tauri';

const tabs = [
  { id: 'library', label: '书库', icon: Library },
  { id: 'reader', label: '阅读', icon: BookOpen },
  { id: 'knowledge', label: '知识库', icon: Database },
  { id: 'qa', label: '智能问答', icon: MessagesSquare },
] satisfies { id: NavTab; label: string; icon: typeof Library }[];

export function SidebarRail() {
  const activeTab = useAppStore((s) => s.activeTab);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const openCount = useAppStore((s) => s.openBookHashes.length);
  const indexing = useKnowledgeStore((s) => Object.values(s.indexingJobs).some((job) => ['parsing', 'chunking', 'embedding', 'writing'].includes(job.stage)));
  const theme = useSettingsStore((s) => s.settings.uiTheme);
  const saving = useSettingsStore((s) => s.saving);
  const toggleTheme = () => { void useSettingsStore.getState().toggleUiTheme().catch((err: unknown) => useAppStore.getState().pushToast({ kind: 'error', title: '主题保存失败', detail: formatError(err) })); };
  const buttonClass = (active: boolean) => `relative flex w-12 flex-col items-center justify-center gap-1 rounded-xl py-2.5 text-[10px] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${active ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]'}`;
  return (
    <nav aria-label="主导航" className="flex w-16 shrink-0 flex-col items-center border-r border-[var(--border-color)] bg-[var(--bg-surface)] py-4">
      <img src="/logo.svg" alt="Folio" title="Folio" draggable={false} className="mb-7 size-11 select-none" />
      <div className="flex flex-col gap-2">
        {tabs.map(({ id, label, icon: Icon }) => <button key={id} title={label} aria-current={activeTab === id ? 'page' : undefined} onClick={() => setActiveTab(id)} className={buttonClass(activeTab === id)}>
          <Icon size={21} strokeWidth={1.7} /><span>{label}</span>
          {id === 'reader' && openCount > 0 && <span className="absolute right-1 top-1 rounded-full bg-[var(--accent)] px-1 text-[9px] leading-3.5 text-white" aria-label={`${openCount} 本已打开`}>{openCount}</span>}
          {id === 'knowledge' && indexing && <span aria-label="正在入库" className="absolute right-2 top-2 size-2 animate-pulse rounded-full bg-[var(--success)]" />}
        </button>)}
      </div>
      <div className="mt-auto flex flex-col gap-2 pt-4">
        <button title={theme === 'dark' ? '切换浅色' : '切换深色'} aria-label={theme === 'dark' ? '切换浅色' : '切换深色'} disabled={saving} onClick={toggleTheme} className={buttonClass(false)}>{theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}<span>{theme === 'dark' ? '浅色' : '深色'}</span></button>
        <button title="设置" aria-current={activeTab === 'settings' ? 'page' : undefined} onClick={() => setActiveTab('settings')} className={buttonClass(activeTab === 'settings')}><Settings size={21} strokeWidth={1.7} /><span>设置</span></button>
      </div>
    </nav>
  );
}
