import { confirm as confirmDialog } from '@tauri-apps/plugin-dialog';
import { useEffect, useState } from 'react';
import type { KnowledgeBase, ParentMode, RetrievalConfig, UpdateKbInput } from '@/types';
import { buildEmbeddingModelKey } from '@/services/modelClient';
import { useKnowledgeStore } from '@/stores/knowledgeStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { RetrievalSettings } from './RetrievalSettings';

export function KbSettingsTab({ kb }: { kb: KnowledgeBase }) {
  const updateKb = useKnowledgeStore((state) => state.updateKb);
  const deleteKb = useKnowledgeStore((state) => state.deleteKb);
  const { getModelsByRole, settings } = useSettingsStore();
  const embeddingModels = getModelsByRole('embedding');
  const [name, setName] = useState(kb.name);
  const [description, setDescription] = useState(kb.description);
  const [embeddingModelId, setEmbeddingModelId] = useState(kb.embeddingModelId);
  const [chunkSize, setChunkSize] = useState(kb.chunkSize);
  const [chunkOverlap, setChunkOverlap] = useState(kb.chunkOverlap);
  const [parentChunkSize, setParentChunkSize] = useState(kb.parentChunkSize);
  const [parentMode, setParentMode] = useState<ParentMode>(kb.parentMode);
  const [retrievalConfig, setRetrievalConfig] = useState<RetrievalConfig>(kb.retrievalConfig);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => { setName(kb.name); setDescription(kb.description); setEmbeddingModelId(kb.embeddingModelId); setChunkSize(kb.chunkSize); setChunkOverlap(kb.chunkOverlap); setParentChunkSize(kb.parentChunkSize); setParentMode(kb.parentMode); setRetrievalConfig(kb.retrievalConfig); }, [kb]);
  const save = async () => {
    setError('');
    if (!name.trim() || !Number.isInteger(chunkSize) || chunkSize <= 0 || !Number.isInteger(chunkOverlap) || chunkOverlap < 0 || chunkOverlap >= chunkSize || !Number.isInteger(parentChunkSize) || parentChunkSize <= 0) {
      setError('请输入名称及有效的分块参数，重叠大小必须小于子块大小。');
      return;
    }
    setSaving(true);
    setSaved(false);
    try {
      const selectedModel = embeddingModels.find((model) => model.id === embeddingModelId);
      const provider = selectedModel ? settings.providers.find((item) => item.id === selectedModel.providerId) : undefined;
      const input: UpdateKbInput = {
        name: name.trim(),
        description: description.trim(),
        embeddingModelId,
        embeddingModelKey: selectedModel && provider ? buildEmbeddingModelKey(provider, selectedModel) : embeddingModelId === kb.embeddingModelId ? kb.embeddingModelKey : '',
        embeddingDim: selectedModel?.embeddingDim ?? (embeddingModelId === kb.embeddingModelId ? kb.embeddingDim : 0),
        chunkSize,
        chunkOverlap,
        parentChunkSize,
        parentMode,
        retrievalConfig,
      };
      await updateKb(kb.id, input);
      setSaved(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };
  const hasCurrentModel = !embeddingModelId || embeddingModels.some((model) => model.id === embeddingModelId);
  return <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.8fr)]"><section className="space-y-5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5"><h3 className="font-semibold text-[var(--fg-primary)]">知识库设置</h3><div className="grid gap-4 sm:grid-cols-2"><label className="text-sm text-[var(--fg-secondary)]">名称<input value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-[var(--fg-primary)]" /></label><label className="text-sm text-[var(--fg-secondary)]">描述<input value={description} onChange={(event) => setDescription(event.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-[var(--fg-primary)]" /></label></div><label className="block text-sm text-[var(--fg-secondary)]">Embedding 模型<select value={embeddingModelId} onChange={(event) => setEmbeddingModelId(event.target.value)} className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-[var(--fg-primary)]"><option value="">仅全文检索（不使用向量）</option>{!hasCurrentModel && <option value={embeddingModelId}>{embeddingModelId}（已移除）</option>}{embeddingModels.map((model) => <option key={model.id} value={model.id}>{model.displayName || model.modelName}</option>)}</select></label>{embeddingModelId !== kb.embeddingModelId && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">Embedding 模型已改变。现有书籍需要重新索引才能使用新的向量空间。</p>}<div><h4 className="mb-2 text-sm font-medium text-[var(--fg-primary)]">分段策略</h4><div className="grid gap-3 sm:grid-cols-4"><label className="text-xs text-[var(--fg-muted)]">父模式<select value={parentMode} onChange={(event) => setParentMode(event.target.value as ParentMode)} className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-2 py-2 text-sm text-[var(--fg-primary)]"><option value="paragraph">段落父子</option><option value="full_doc">章节全文</option><option value="none">单层分段</option></select></label>{[['子块大小', chunkSize, setChunkSize], ['重叠大小', chunkOverlap, setChunkOverlap], ['父块大小', parentChunkSize, setParentChunkSize]].map(([label, value, setter]) => <label key={String(label)} className="text-xs text-[var(--fg-muted)]">{String(label)}<input type="number" min={0} value={Number(value)} onChange={(event) => (setter as (next: number) => void)(Number(event.target.value))} className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-2 py-2 text-sm text-[var(--fg-primary)]" /></label>)}</div></div><div><h4 className="mb-3 text-sm font-medium text-[var(--fg-primary)]">默认检索配置</h4><RetrievalSettings value={retrievalConfig} onChange={setRetrievalConfig} /></div><div className="flex items-center gap-3"><button onClick={() => void save()} disabled={saving} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm text-white disabled:opacity-50">{saving ? '保存中…' : '保存设置'}</button>{error && <span role="alert" className="text-xs text-[var(--danger)]">{error}</span>}{saved && <span className="text-xs text-[var(--success)]">已保存</span>}</div></section><section className="h-fit rounded-xl border border-red-200 bg-[var(--bg-surface)] p-5"><h3 className="font-semibold text-[var(--danger)]">危险区域</h3><p className="mt-2 text-sm text-[var(--fg-muted)]">删除后将移除知识库、文档和分段数据。</p><button onClick={async () => { if (await confirmDialog(`确认删除知识库“${kb.name}”？`)) void deleteKb(kb.id); }} className="mt-4 rounded-lg border border-red-300 px-3 py-2 text-sm text-[var(--danger)]">删除知识库</button></section></div>;
}
