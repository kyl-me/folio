import type { RetrievalConfig, RerankMode, SearchMethod } from '@/types';
import { useSettingsStore } from '@/stores/settingsStore';

interface RetrievalSettingsProps {
  value: RetrievalConfig;
  onChange: (value: RetrievalConfig) => void;
  compact?: boolean;
}

const fieldClass = 'mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] px-3 py-2 text-sm text-[var(--fg-primary)]';

export function RetrievalSettings({ value, onChange, compact = false }: RetrievalSettingsProps) {
  const { getModelsByRole } = useSettingsStore();
  const rerankModels = getModelsByRole('rerank');

  return (
    <div className="space-y-4 text-sm text-[var(--fg-secondary)]">
      <div className="grid grid-cols-2 gap-3">
        <label>检索方式
          <select className={fieldClass} value={value.searchMethod} onChange={(event) => onChange({ ...value, searchMethod: event.target.value as SearchMethod })}>
            <option value="hybrid">混合检索</option>
            <option value="semantic">语义向量</option>
            <option value="full_text">全文关键词</option>
          </select>
        </label>
        <label>Top-K
          <input className={fieldClass} type="number" min={1} max={50} value={value.topK} onChange={(event) => onChange({ ...value, topK: Math.max(1, Math.min(50, Number(event.target.value))) })} />
        </label>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" className="accent-[var(--accent)]" checked={value.rerankEnabled} onChange={(event) => onChange({ ...value, rerankEnabled: event.target.checked })} />
        启用重排序
      </label>
      {!compact && <>
        <label className="block">融合 / 重排序方式
          <select className={fieldClass} value={value.rerankMode} onChange={(event) => onChange({ ...value, rerankMode: event.target.value as RerankMode })}>
            <option value="rrf">RRF 倒数排名融合</option>
            <option value="weighted_score">加权融合</option>
            <option value="rerank_model">Rerank 模型</option>
          </select>
        </label>
        {value.rerankMode === 'rerank_model' && <label className="block">Rerank 模型
          <select className={fieldClass} value={value.rerankModelId ?? ''} onChange={(event) => onChange({ ...value, rerankModelId: event.target.value || undefined })}>
            <option value="">使用默认模型</option>
            {rerankModels.map((model) => <option key={model.id} value={model.id}>{model.displayName || model.modelName}</option>)}
          </select>
          {rerankModels.length === 0 && <span className="mt-1 block text-xs text-[var(--warning)]">尚未配置 Rerank 模型，将使用融合排序。</span>}
        </label>}
        <label className="block">
          <span className="flex justify-between text-xs"><span>向量 {value.vectorWeight.toFixed(2)}</span><span>关键词 {value.keywordWeight.toFixed(2)}</span></span>
          <input className="mt-2 w-full accent-[var(--accent)]" type="range" min={0} max={1} step={0.05} value={value.vectorWeight} onChange={(event) => {
            const weight = Number(event.target.value);
            onChange({ ...value, vectorWeight: weight, keywordWeight: Number((1 - weight).toFixed(2)) });
          }} />
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-[var(--accent)]" checked={value.scoreThresholdEnabled} onChange={(event) => onChange({ ...value, scoreThresholdEnabled: event.target.checked })} />启用得分阈值 <span className="ml-auto font-mono text-xs">{value.scoreThreshold.toFixed(2)}</span></label>
        {value.scoreThresholdEnabled && <input aria-label="得分阈值" className="w-full accent-[var(--accent)]" type="range" min={0} max={1} step={0.01} value={value.scoreThreshold} onChange={(event) => onChange({ ...value, scoreThreshold: Number(event.target.value) })} />}
      </>}
    </div>
  );
}
