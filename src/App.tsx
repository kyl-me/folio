import { useEffect } from 'react';
import { SidebarRail } from '@/components/layout/SidebarRail';
import { ToastHost } from '@/components/layout/ToastHost';
import { LibraryView } from '@/components/library/LibraryView';
import { ReaderView } from '@/components/reader/ReaderView';
import { KnowledgeWorkbench } from '@/components/knowledge/KnowledgeWorkbench';
import { QaWorkbench } from '@/components/qa/QaWorkbench';
import { SettingsView } from '@/components/settings/SettingsView';
import { useAppStore } from '@/stores/appStore';
import { useLibraryStore } from '@/stores/libraryStore';
import { useKnowledgeStore } from '@/stores/knowledgeStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { formatError } from '@/services/tauri';

const pageClass = 'flex min-h-0 min-w-0 flex-1 flex-col';

export default function App() {
  const activeTab = useAppStore((s) => s.activeTab);
  const hasOpenBooks = useAppStore((s) => s.openBookHashes.length > 0);
  useEffect(() => {
    const tasks = [
      { title: '设置加载失败', run: useSettingsStore.getState().loadSettings },
      { title: '书库加载失败', run: useLibraryStore.getState().loadBooks },
      { title: '知识库加载失败', run: useKnowledgeStore.getState().loadKbs },
    ];
    for (const task of tasks) {
      void task.run().catch((err: unknown) => useAppStore.getState().pushToast({ kind: 'error', title: task.title, detail: formatError(err) }));
    }
  }, []);
  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg-app)] text-[var(--fg-primary)]">
      <SidebarRail />
      <main className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {/* Every page fills the remaining width; column flex stretches the page horizontally. */}
        {activeTab === 'library' && <div className={pageClass}><LibraryView /></div>}
        {(hasOpenBooks || activeTab === 'reader') && (
          <div className={activeTab === 'reader' ? pageClass : 'hidden'}><ReaderView /></div>
        )}
        {activeTab === 'knowledge' && <div className={pageClass}><KnowledgeWorkbench /></div>}
        {activeTab === 'qa' && <div className={pageClass}><QaWorkbench /></div>}
        <div className={activeTab === 'settings' ? pageClass : 'hidden'}><SettingsView /></div>
      </main>
      <ToastHost />
    </div>
  );
}
