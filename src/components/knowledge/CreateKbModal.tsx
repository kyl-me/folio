import { useMemo, useState } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import type { CreateKbInput, ParentMode, SearchMethod, RerankMode } from '@/types';
import { buildEmbeddingModelKey } from '@/services/modelClient';
import { useSettingsStore } from '@/stores/settingsStore';
import { useAppStore } from '@/stores/appStore';

interface CreateKbModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (input: CreateKbInput) => Promise<void>;
}

const parentModes: Array<{ value: ParentMode; title: string; detail: string }> = [
  { value: 'paragraph', title: '段落父子分段', detail: '按段落生成父块与子块，适合大多数书籍' },
  { value: 'full_doc', title: '章节全文父子分段', detail: '以完整章节作为父块，保留更多上下文' },
  { value: 'none', title: '普通单层分段', detail: '只生成均匀的单层检索分段' },
];

export function CreateKbModal({ open, onClose, onCreate }: CreateKbModalProps) {
  const { getModelsByRole, settings } = useSettingsStore();
  const embeddingModels = getModelsByRole('embedding');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [embeddingModelId, setEmbeddingModelId] = useState(settings.defaultEmbeddingModelId ?? '');
  const [parentMode, setParentMode] = useState<ParentMode>('paragraph');
  const [chunkSize, setChunkSize] = useState(350);
  const [chunkOverlap, setChunkOverlap] = useState(60);
  const [parentChunkSize, setParentChunkSize] = useState(1000);
  const [searchMethod, setSearchMethod] = useState<SearchMethod>('hybrid');
  const [topK, setTopK] = useState(6);
  const [rerankMode, setRerankMode] = useState<RerankMode>('rrf');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const selectedModel = useMemo(() => embeddingModels.find((model) => model.id === embeddingModelId), [embeddingModelId, embeddingModels]);
  if (!open) return null;

  const goSettings = () => {
    useAppStore.getState().setActiveTab('settings');
    onClose();
  };

  const submit = async () => {
    if (!name.trim()) {
      setError('请输入知识库名称');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const input: CreateKbInput = {
        name: name.trim(),
        description: description.trim(),
        embeddingModelId: selectedModel?.id ?? '',
        embeddingModelKey: selectedModel ? (() => {
          const provider = settings.providers.find((item) => item.id === selectedModel.providerId);
          return provider ? buildEmbeddingModelKey(provider, selectedModel) : '';
        })() : '',
        embeddingDim: selectedModel?.embeddingDim ?? 0,
        chunkSize: Math.max(80, chunkSize),
        chunkOverlap: Math.max(0, Math.min(chunkOverlap, chunkSize - 1)),
        parentChunkSize: Math.max(chunkSize, parentChunkSize),
        parentMode,
        retrievalConfig: {
          searchMethod,
          topK: Math.max(1, topK),
          scoreThresholdEnabled: false,
          scoreThreshold: 0.35,
          rerankEnabled: false,
          rerankMode,
          vectorWeight: 0.7,
          keywordWeight: 0.3,
        },
      };
      await onCreate(input);
      setName('');
      setDescription('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-6" role="dialog" aria-modal="true">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-color)] px-6 py-4">
          <div><h2 className="text-lg font-semibold text-[var(--fg-primary)]">新建知识库</h2><p className="text-xs text-[var(--fg-muted)]">创建后可以从书库添加书籍并开始索引</p></div>
          <button className="rounded-lg p-2 text-[var(--fg-muted)] hover:bg-[var(--bg-subtle)]" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
        <div className="space-y-6 p-6">
          <section className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm text-[var(--fg-secondary)]">名称<input value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：我的读书笔记" className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]" /></label>
            <label className="text-sm text-[var(--fg-secondary)]">描述<input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="描述这个知识库的用途" className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]" /></label>
          </section>
          <section>
            <div className="mb-2 flex items-center justify-between"><h3 className="font-medium text-[var(--fg-primary)]">Embedding 模型</h3><span className="text-xs text-[var(--fg-muted)]">可先使用全文检索</span></div>
            {embeddingModels.length === 0 && <div className="mb-3 flex items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800"><AlertTriangle size={16} /><span className="flex-1">尚未配置 Embedding 模型。仍可创建全文检索知识库。</span><button onClick={goSettings} className="rounded-md border border-amber-400 px-2 py-1 text-xs">前往设置</button></div>}
            <select value={embeddingModelId} onChange={(event) => setEmbeddingModelId(event.target.value)} className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-sm text-[var(--fg-primary)]"><option value="">仅全文检索（不使用向量）</option>{embeddingModels.map((model) => <option key={model.id} value={model.id}>{model.displayName || model.modelName}</option>)}</select>
          </section>
          <section><h3 className="mb-2 font-medium text-[var(--fg-primary)]">分段策略</h3><div className="grid gap-2 md:grid-cols-3">{parentModes.map((mode) => <button key={mode.value} onClick={() => setParentMode(mode.value)} className={`rounded-xl border p-3 text-left transition ${parentMode === mode.value ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border-color)] hover:border-[var(--border-strong)]'}`}><div className="flex items-center gap-2 text-sm font-medium text-[var(--fg-primary)]">{parentMode === mode.value && <Check size={15} className="text-[var(--accent)]" />}{mode.title}</div><p className="mt-1 text-xs text-[var(--fg-muted)]">{mode.detail}</p></button>)}</div><div className="mt-3 grid gap-3 sm:grid-cols-3">{[['子块大小', chunkSize, setChunkSize], ['重叠大小', chunkOverlap, setChunkOverlap], ['父块大小', parentChunkSize, setParentChunkSize]].map(([label, value, setter]) => <label key={String(label)} className="text-xs text-[var(--fg-muted)]">{String(label)}<input type="number" min={0} value={Number(value)} onChange={(event) => (setter as (next: number) => void)(Number(event.target.value))} className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-sm text-[var(--fg-primary)]" /></label>)}</div></section>
          <section><h3 className="mb-2 font-medium text-[var(--fg-primary)]">初始检索设置</h3><div className="grid gap-3 sm:grid-cols-3"><label className="text-xs text-[var(--fg-muted)]">检索方式<select value={searchMethod} onChange={(event) => setSearchMethod(event.target.value as SearchMethod)} className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-2 py-2 text-sm text-[var(--fg-primary)]"><option value="hybrid">混合检索</option><option value="semantic">语义向量</option><option value="full_text">全文关键词</option></select></label><label className="text-xs text-[var(--fg-muted)]">Top-K<input type="number" min={1} max={30} value={topK} onChange={(event) => setTopK(Number(event.target.value))} className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-2 py-2 text-sm text-[var(--fg-primary)]" /></label><label className="text-xs text-[var(--fg-muted)]">融合方式<select value={rerankMode} onChange={(event) => setRerankMode(event.target.value as RerankMode)} className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-2 py-2 text-sm text-[var(--fg-primary)]"><option value="rrf">RRF 倒数排名融合</option><option value="weighted_score">加权融合</option><option value="rerank_model">Rerank 模型</option></select></label></div></section>
          {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--border-color)] px-6 py-4"><button onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-[var(--fg-secondary)] hover:bg-[var(--bg-subtle)]">取消</button><button disabled={saving} onClick={() => void submit()} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{saving ? '创建中…' : '创建知识库'}</button></div>
      </div>
    </div>
  );
}
