import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, CheckCircle2, ChevronDown, ChevronUp, CircleAlert, Download, Eye, EyeOff, HardDrive, Info, Loader2, Monitor, Moon, Pencil, Plus, RefreshCw, Save, Server, Sun, Trash2, X, Zap } from 'lucide-react';
import type { AppSettings, ModelEntry, ModelProvider, ModelRole, ProviderType, StorageStats } from '@/types';
import { useSettingsStore } from '@/stores/settingsStore';
import { useAppStore } from '@/stores/appStore';
import { discoverProviderModels, testProviderConnection } from '@/services/modelClient';
import type { ProviderTestResult } from '@/services/modelClient';
import { formatError, getStorageStats, isTauriRuntime } from '@/services/tauri';
import { ModalFrame, fieldClass, formatFileSize, primaryButtonClass, secondaryButtonClass } from '@/components/library/BookDetailModal';
import { AboutPanel } from './AboutPanel';

type SettingsSection = 'providers' | 'models' | 'storage' | 'about';
const roleLabels: Record<ModelRole, string> = { llm: 'LLM 对话模型', embedding: 'Embedding 向量模型', rerank: 'Rerank 重排模型' };
const roles: ModelRole[] = ['llm', 'embedding', 'rerank'];
const presets: { name: string; type: ProviderType; baseUrl: string }[] = [
  { name: 'Ollama (本地)', type: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  { name: 'OpenAI', type: 'openai-compatible', baseUrl: 'https://api.openai.com/v1' },
  { name: 'DeepSeek', type: 'openai-compatible', baseUrl: 'https://api.deepseek.com/v1' },
  { name: 'SiliconFlow (硅基流动)', type: 'openai-compatible', baseUrl: 'https://api.siliconflow.cn/v1' },
  { name: '阿里云百炼 (DashScope)', type: 'openai-compatible', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
  { name: '自定义 OpenAI 兼容', type: 'openai-compatible', baseUrl: '' },
];

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="block space-y-1.5 text-xs text-[var(--fg-secondary)]"><span>{label}</span>{children}{hint && <span className="block text-[11px] leading-relaxed text-[var(--fg-muted)]">{hint}</span>}</label>;
}

function ProviderCard({ provider, models, onChange, onRemove, onAddModel }: { provider: ModelProvider; models: ModelEntry[]; onChange: (provider: ModelProvider) => void; onRemove: () => void; onAddModel: (modelName: string, role: ModelRole) => void }) {
  const [showKey, setShowKey] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [busy, setBusy] = useState<'test' | 'discover' | null>(null);
  const [result, setResult] = useState<ProviderTestResult | null>(null);
  const [discovered, setDiscovered] = useState<string[] | null>(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const identity = `${provider.type}\n${provider.baseUrl}\n${provider.apiKey}`;
  const latestIdentity = useRef(identity);
  latestIdentity.current = identity;
  useEffect(() => { setResult(null); setDiscovered(null); setError(''); }, [identity]);
  async function run(action: 'test' | 'discover') {
    setBusy(action);
    setError('');
    const startedIdentity = identity;
    try {
      if (action === 'test') {
        const response = await testProviderConnection(provider);
        if (latestIdentity.current === startedIdentity) setResult(response);
      } else {
        const names = await discoverProviderModels(provider);
        if (latestIdentity.current === startedIdentity) setDiscovered(names);
      }
    } catch (err) { if (latestIdentity.current === startedIdentity) setError(formatError(err)); }
    finally { setBusy(null); }
  }
  return <article className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)]">
    <div className="flex items-center gap-3 px-5 py-4"><span className={`size-2 rounded-full ${provider.enabled ? 'bg-[var(--success)]' : 'bg-[var(--fg-muted)]'}`} /><h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{provider.name || '未命名服务商'}</h3><span className="text-[10px] text-[var(--fg-muted)]">{provider.type === 'ollama' ? '本地 Ollama' : 'OpenAI 兼容'}</span><button type="button" role="switch" aria-checked={provider.enabled} aria-label={`启用 ${provider.name}`} onClick={() => onChange({ ...provider, enabled: !provider.enabled })} className={`relative h-5 w-9 rounded-full transition-colors ${provider.enabled ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'}`}><span className={`absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-transform ${provider.enabled ? 'left-0.5 translate-x-4' : 'left-0.5'}`} /></button><button title="删除服务商" aria-label={`删除 ${provider.name}`} onClick={onRemove} className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--danger)]"><Trash2 size={16} /></button><button title={expanded ? '收起' : '展开'} aria-label={expanded ? '收起服务商' : '展开服务商'} aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]">{expanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}</button></div>
    {expanded && <div className="space-y-4 border-t border-[var(--border-color)] p-5">
      <div className="grid gap-4 md:grid-cols-2"><Field label="名称"><input value={provider.name} onChange={(e) => onChange({ ...provider, name: e.target.value })} className={fieldClass} /></Field><Field label="接口类型"><select value={provider.type} onChange={(e) => onChange({ ...provider, type: e.target.value as ProviderType })} className={fieldClass}><option value="openai-compatible">OpenAI 兼容</option><option value="ollama">Ollama</option></select></Field><Field label="Base URL" hint={provider.type === 'ollama' ? '本地服务通常为 http://127.0.0.1:11434' : '填写 API 根地址，例如 https://api.openai.com/v1'}><input type="url" value={provider.baseUrl} onChange={(e) => onChange({ ...provider, baseUrl: e.target.value })} placeholder="https://…/v1" className={fieldClass} /></Field><Field label="API Key"><div className="relative"><input type={showKey ? 'text' : 'password'} autoComplete="off" spellCheck={false} value={provider.apiKey} onChange={(e) => onChange({ ...provider, apiKey: e.target.value })} placeholder={provider.type === 'ollama' ? '本地服务可留空' : '输入 API Key'} className={`${fieldClass} pr-10`} /><button title={showKey ? '隐藏密钥' : '显示密钥'} aria-label={showKey ? '隐藏密钥' : '显示密钥'} type="button" onClick={() => setShowKey(!showKey)} className="absolute right-2 top-2 rounded p-0.5 text-[var(--fg-muted)]">{showKey ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></Field></div>
      <div className="flex flex-wrap items-center gap-2"><button disabled={busy !== null || !provider.baseUrl.trim()} onClick={() => { void run('test'); }} className={secondaryButtonClass}>{busy === 'test' ? <Loader2 size={15} className="animate-spin" /> : <Zap size={15} />}测试连接</button><button disabled={busy !== null || !provider.baseUrl.trim()} onClick={() => { void run('discover'); }} className={secondaryButtonClass}>{busy === 'discover' ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}拉取模型列表</button>{result && <span className={`flex items-center gap-1.5 text-xs ${result.ok ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>{result.ok ? <CheckCircle2 size={14} /> : <CircleAlert size={14} />}{result.ok ? `${Math.round(result.latencyMs)} ms · 发现 ${result.models.length} 个模型` : result.error ?? '连接失败'}</span>}</div>
      {error && <p role="alert" className="break-words text-xs text-[var(--danger)]">{error}</p>}
      {discovered !== null && <div className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-app)] p-3"><div className="mb-3 flex items-center gap-3"><span className="text-xs font-medium">发现 {discovered.length} 个模型</span><input aria-label="筛选发现的模型" placeholder="筛选模型名称" value={filter} onChange={(e) => setFilter(e.target.value)} className={`${fieldClass} ml-auto max-w-55 py-1.5`} /></div><div className="max-h-65 space-y-1 overflow-y-auto">{discovered.length === 0 ? <p className="py-3 text-xs text-[var(--fg-muted)]">服务商返回的模型列表为空，可在模型注册表手动添加。</p> : discovered.filter((name) => name.toLowerCase().includes(filter.toLowerCase())).map((name) => <div key={name} className="flex flex-wrap items-center gap-2 rounded-lg px-2 py-2 hover:bg-[var(--bg-elevated)]"><span className="min-w-35 flex-1 break-all font-mono text-xs">{name}</span>{roles.map((role) => { const exists = models.some((model) => model.providerId === provider.id && model.role === role && model.modelName === name); return <button key={role} title={`添加为${roleLabels[role]}`} disabled={exists} onClick={() => onAddModel(name, role)} className="inline-flex items-center gap-1 rounded-md border border-[var(--border-color)] px-2 py-1 text-[10px] text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:text-[var(--fg-muted)]">{exists ? <Check size={11} /> : <Plus size={11} />}{role === 'llm' ? 'LLM' : role === 'embedding' ? 'Embedding' : 'Rerank'}</button>; })}</div>)}</div></div>}
    </div>}
  </article>;
}

function ModelEditor({ model, providers, onSave, onClose }: { model: ModelEntry; providers: ModelProvider[]; onSave: (model: ModelEntry) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(model);
  const update = (patch: Partial<ModelEntry>) => setDraft((current) => ({ ...current, ...patch }));
  return <ModalFrame title={model.modelName ? '编辑模型' : '添加模型'} onClose={onClose}>
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault();
      const next: ModelEntry = { id: draft.id, providerId: draft.providerId, role: draft.role, modelName: draft.modelName.trim(), displayName: draft.displayName.trim() || draft.modelName.trim() };
      if (draft.role === 'llm') { next.contextWindow = draft.contextWindow; next.temperature = draft.temperature; }
      if (draft.role === 'embedding') { next.embeddingDim = draft.embeddingDim; next.maxBatchSize = draft.maxBatchSize ?? 16; next.queryPrefix = draft.queryPrefix; next.documentPrefix = draft.documentPrefix; }
      onSave(next);
    }}>
      <div className="grid grid-cols-2 gap-4"><Field label="服务商"><select required value={draft.providerId} onChange={(e) => update({ providerId: e.target.value })} className={fieldClass}><option value="" disabled>选择服务商</option>{providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.name}{!provider.enabled && '（已停用）'}</option>)}</select></Field><Field label="模型角色"><select value={draft.role} onChange={(e) => update({ role: e.target.value as ModelRole })} className={fieldClass}>{roles.map((role) => <option key={role} value={role}>{roleLabels[role]}</option>)}</select></Field></div>
      <Field label="模型标识 modelName" hint="使用服务商 API 中的完整模型名称。"><input required value={draft.modelName} onChange={(e) => update({ modelName: e.target.value })} placeholder={draft.role === 'rerank' ? 'BAAI/bge-reranker-v2-m3' : draft.role === 'embedding' ? 'BAAI/bge-m3' : 'gpt-4o-mini'} className={fieldClass} /></Field>
      <Field label="显示名称"><input value={draft.displayName} onChange={(e) => update({ displayName: e.target.value })} placeholder="留空则使用模型标识" className={fieldClass} /></Field>
      {draft.role === 'llm' && <div className="grid grid-cols-2 gap-4"><Field label="上下文窗口 tokens"><input type="number" min={1} step={1} value={draft.contextWindow ?? ''} onChange={(e) => update({ contextWindow: e.target.value ? Number(e.target.value) : undefined })} placeholder="128000" className={fieldClass} /></Field><Field label="Temperature"><input type="number" min={0} max={2} step={0.05} value={draft.temperature ?? ''} onChange={(e) => update({ temperature: e.target.value ? Number(e.target.value) : undefined })} placeholder="0.7" className={fieldClass} /></Field></div>}
      {draft.role === 'embedding' && <><div className="grid grid-cols-2 gap-4"><Field label="向量维度 embeddingDim" hint="填写该模型实际输出维度。"><input type="number" required min={1} step={1} value={draft.embeddingDim ?? ''} onChange={(e) => update({ embeddingDim: e.target.value ? Number(e.target.value) : undefined })} placeholder="1024 / 1536 / 768" className={fieldClass} /></Field><Field label="每批文本数 maxBatchSize"><input type="number" min={1} step={1} value={draft.maxBatchSize ?? 16} onChange={(e) => update({ maxBatchSize: e.target.value ? Number(e.target.value) : undefined })} className={fieldClass} /></Field></div><Field label="Query 前缀" hint="BGE / E5 非对称模型通常需要不同前缀。E5 查询常用 query: ，文档常用 passage: ，请保留末尾空格并以模型文档为准。"><textarea rows={2} value={draft.queryPrefix ?? ''} onChange={(e) => update({ queryPrefix: e.target.value })} placeholder="query: " className={`${fieldClass} font-mono`} /></Field><Field label="Document 前缀"><textarea rows={2} value={draft.documentPrefix ?? ''} onChange={(e) => update({ documentPrefix: e.target.value })} placeholder="passage: " className={`${fieldClass} font-mono`} /></Field></>}
      <div className="flex justify-end gap-2 border-t border-[var(--border-color)] pt-4"><button type="button" onClick={onClose} className={secondaryButtonClass}>取消</button><button type="submit" disabled={!draft.providerId || !draft.modelName.trim()} className={primaryButtonClass}><Check size={16} />应用到草稿</button></div>
    </form>
  </ModalFrame>;
}

function StoragePanel() {
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const theme = useSettingsStore((s) => s.settings.uiTheme);
  const saving = useSettingsStore((s) => s.saving);
  async function refresh() {
    if (!isTauriRuntime()) { setError('存储统计需要在 Folio 桌面应用中查看。'); return; }
    setLoading(true);
    setError('');
    try { setStats(await getStorageStats()); }
    catch (err) { setError(formatError(err)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  async function setTheme(next: 'light' | 'dark') {
    if (next === theme) return;
    try { await useSettingsStore.getState().toggleUiTheme(); useAppStore.getState().pushToast({ kind: 'success', title: '外观已保存' }); }
    catch (err) { useAppStore.getState().pushToast({ kind: 'error', title: '外观保存失败', detail: formatError(err) }); }
  }
  const onDDrive = stats ? /^d:[\\/]/i.test(stats.dataDir) : false;
  return <div className="space-y-6"><section className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5"><div className="mb-5 flex items-center justify-between"><h2 className="flex items-center gap-2 text-sm font-semibold"><HardDrive size={18} />本地存储</h2><button disabled={loading} onClick={() => { void refresh(); }} className={secondaryButtonClass}><RefreshCw size={14} className={loading ? 'animate-spin' : ''} />刷新</button></div>{error && <p role="alert" className="mb-4 text-xs text-[var(--danger)]">{error}</p>}{stats ? <><div className="rounded-lg bg-[var(--bg-app)] p-4"><p className="mb-2 text-xs text-[var(--fg-muted)]">数据目录</p><p className="select-text break-all font-mono text-sm">{stats.dataDir}</p><p className={`mt-2 flex items-center gap-1.5 text-xs ${onDDrive ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>{onDDrive ? <CheckCircle2 size={13} /> : <CircleAlert size={13} />}{onDDrive ? '已确认存储于 D: 盘' : '当前数据目录不在 D: 盘，请检查桌面应用的数据目录配置。'}</p></div><dl className="mt-5 grid grid-cols-2 gap-5 lg:grid-cols-4">{[{ label: '书籍数量', value: `${stats.booksCount} 本` }, { label: '书籍文件', value: formatFileSize(stats.booksBytes) }, { label: 'SQLite 数据库', value: formatFileSize(stats.dbBytes) }, { label: '向量缓存', value: `${stats.embeddingCacheEntries.toLocaleString()} 条` }].map((item) => <div key={item.label}><dt className="text-xs text-[var(--fg-muted)]">{item.label}</dt><dd className="mt-2 text-lg font-semibold tabular-nums">{item.value}</dd></div>)}</dl></> : loading && <p className="py-6 text-center text-sm text-[var(--fg-muted)]">正在读取统计…</p>}</section><section className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5"><h2 className="mb-4 flex items-center gap-2 text-sm font-semibold"><Monitor size={18} />界面外观</h2><div className="flex gap-3">{([{ id: 'light', label: '浅色', icon: Sun }, { id: 'dark', label: '深色', icon: Moon }] as const).map(({ id, label, icon: Icon }) => <button key={id} disabled={saving} aria-pressed={theme === id} onClick={() => { void setTheme(id); }} className={`flex w-32 items-center justify-center gap-2 rounded-xl border px-5 py-4 text-sm ${theme === id ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]' : 'border-[var(--border-color)] hover:bg-[var(--bg-elevated)]'}`}><Icon size={19} />{label}{theme === id && <Check size={14} />}</button>)}</div></section></div>;
}

export function SettingsView() {
  const settings = useSettingsStore((s) => s.settings);
  const saving = useSettingsStore((s) => s.saving);
  const [draft, setDraft] = useState(settings);
  const [dirty, setDirty] = useState(false);
  const savedSettings = useRef(settings);
  const observedSettings = useRef(settings);
  const [section, setSection] = useState<SettingsSection>('providers');
  const [roleFilter, setRoleFilter] = useState<ModelRole>('llm');
  const [editing, setEditing] = useState<ModelEntry | null>(null);
  const [removing, setRemoving] = useState<{ type: 'provider' | 'model'; id: string; name: string } | null>(null);
  useEffect(() => {
    if (observedSettings.current === settings) return;
    observedSettings.current = settings;
    if (!dirty) { setDraft(settings); savedSettings.current = settings; }
  }, [settings, dirty]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  function update(next: AppSettings) { setDraft(next); setDirty(true); }
  function addPreset(preset: typeof presets[number]) {
    update({ ...draft, providers: [...draft.providers, { ...preset, id: crypto.randomUUID(), apiKey: '', enabled: true }] });
  }
  function saveModel(model: ModelEntry) {
    if (draft.models.some((existing) => existing.id !== model.id && existing.providerId === model.providerId && existing.role === model.role && existing.modelName === model.modelName)) {
      useAppStore.getState().pushToast({ kind: 'warning', title: '此服务商下已注册同名同角色模型' });
      return;
    }
    update({ ...draft, models: draft.models.some((existing) => existing.id === model.id) ? draft.models.map((existing) => existing.id === model.id ? model : existing) : [...draft.models, model] });
    setEditing(null);
  }
  function addDiscoveredModel(providerId: string, name: string, role: ModelRole) {
    const model: ModelEntry = { id: crypto.randomUUID(), providerId, role, modelName: name, displayName: name, ...(role === 'embedding' ? { maxBatchSize: 16 } : {}) };
    if (role === 'embedding') setEditing(model);
    else { saveModel(model); useAppStore.getState().pushToast({ kind: 'info', title: '模型已加入草稿', detail: '点击右上角保存更改以完成注册。' }); }
  }
  function remove() {
    if (!removing) return;
    const models = draft.models.filter((model) => removing.type === 'provider' ? model.providerId !== removing.id : model.id !== removing.id);
    const ids = new Set(models.map((model) => model.id));
    update({ ...draft, providers: removing.type === 'provider' ? draft.providers.filter((provider) => provider.id !== removing.id) : draft.providers, models, defaultLlmModelId: ids.has(draft.defaultLlmModelId ?? '') ? draft.defaultLlmModelId : undefined, defaultEmbeddingModelId: ids.has(draft.defaultEmbeddingModelId ?? '') ? draft.defaultEmbeddingModelId : undefined, defaultRerankModelId: ids.has(draft.defaultRerankModelId ?? '') ? draft.defaultRerankModelId : undefined });
    setRemoving(null);
  }
  async function save() {
    const invalid = draft.providers.find((provider) => !provider.name.trim() || !/^https?:\/\/[^\s]+$/i.test(provider.baseUrl.trim()));
    if (invalid) { useAppStore.getState().pushToast({ kind: 'warning', title: '请完善服务商配置', detail: `${invalid.name || '未命名服务商'} 需要名称和有效的 HTTP / HTTPS Base URL。` }); setSection('providers'); return; }
    const current = useSettingsStore.getState().settings;
    try {
      const persisted = await useSettingsStore.getState().saveSettings({ ...draft, providers: draft.providers.map((provider) => ({ ...provider, name: provider.name.trim(), baseUrl: provider.baseUrl.trim(), apiKey: provider.apiKey.trim() })), reader: current.reader, uiTheme: current.uiTheme });
      setDraft(persisted);
      savedSettings.current = persisted;
      setDirty(false);
      useAppStore.getState().pushToast({ kind: 'success', title: '设置已保存' });
    } catch (err) { useAppStore.getState().pushToast({ kind: 'error', title: '设置保存失败', detail: formatError(err) }); }
  }
  const sections: { id: SettingsSection; label: string; icon: typeof Server }[] = [{ id: 'providers', label: '模型服务商', icon: Server }, { id: 'models', label: '模型注册表', icon: Zap }, { id: 'storage', label: '存储与外观', icon: HardDrive }, { id: 'about', label: '关于', icon: Info }];
  const defaults: { role: ModelRole; key: 'defaultLlmModelId' | 'defaultEmbeddingModelId' | 'defaultRerankModelId' }[] = [{ role: 'llm', key: 'defaultLlmModelId' }, { role: 'embedding', key: 'defaultEmbeddingModelId' }, { role: 'rerank', key: 'defaultRerankModelId' }];
  return <section className="flex min-h-0 min-w-0 flex-1 flex-col">
    <header className="shrink-0 border-b border-[var(--border-color)] bg-[var(--bg-surface)] px-7 pt-6"><div className="flex flex-wrap items-center gap-3"><h1 className="mr-auto text-xl font-semibold tracking-tight">设置</h1><span role="status" className={`flex items-center gap-1.5 text-xs ${dirty ? 'text-[var(--warning)]' : 'text-[var(--fg-muted)]'}`}>{dirty ? <span className="size-1.5 rounded-full bg-[var(--warning)]" /> : <Check size={13} />}{dirty ? '有未保存更改' : '已保存'}</span>{dirty && <button disabled={saving} onClick={() => { setDraft(savedSettings.current); setDirty(false); }} className={secondaryButtonClass}><X size={14} />撤销更改</button>}<button disabled={!dirty || saving} onClick={() => { void save(); }} className={primaryButtonClass}>{saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}保存更改</button></div><div className="mt-5 flex gap-6" role="tablist" aria-label="设置分类">{sections.map(({ id, label, icon: Icon }) => <button key={id} role="tab" aria-selected={section === id} onClick={() => setSection(id)} className={`flex items-center gap-2 border-b-2 pb-3 text-sm ${section === id ? 'border-[var(--accent)] font-medium text-[var(--accent)]' : 'border-transparent text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'}`}><Icon size={16} />{label}</button>)}</div></header>
    <div className="min-h-0 flex-1 overflow-y-auto p-7"><div className="mx-auto max-w-5xl">
      {section === 'providers' && <div className="space-y-5"><div><p className="mb-3 text-xs font-medium text-[var(--fg-muted)]">快速添加服务商</p><div className="flex flex-wrap gap-2">{presets.map((preset) => <button key={preset.name} disabled={saving} onClick={() => addPreset(preset)} className={secondaryButtonClass}><Plus size={14} />{preset.name}</button>)}</div></div>{draft.providers.length === 0 && <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-10 text-center text-sm text-[var(--fg-muted)]">添加服务商以连接本地或远程模型。</div>}<fieldset disabled={saving} className="space-y-4">{draft.providers.map((provider) => <ProviderCard key={provider.id} provider={provider} models={draft.models} onChange={(next) => update({ ...draft, providers: draft.providers.map((item) => item.id === next.id ? next : item) })} onRemove={() => setRemoving({ type: 'provider', id: provider.id, name: provider.name })} onAddModel={(name, role) => addDiscoveredModel(provider.id, name, role)} />)}</fieldset></div>}
      {section === 'models' && <div className="space-y-6"><section className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5"><h2 className="mb-4 text-sm font-semibold">默认模型</h2><div className="grid gap-4 lg:grid-cols-3">{defaults.map(({ role, key }) => <Field key={role} label={roleLabels[role]}><select disabled={saving} value={draft[key] ?? ''} onChange={(e) => update({ ...draft, [key]: e.target.value || undefined })} className={fieldClass}><option value="">未设置</option>{draft.models.filter((model) => model.role === role).map((model) => { const provider = draft.providers.find((item) => item.id === model.providerId); return <option key={model.id} value={model.id} disabled={!provider?.enabled}>{model.displayName} · {provider?.name ?? '服务商已删除'}{!provider?.enabled && '（已停用）'}</option>; })}</select></Field>)}</div></section>
        <div className="flex flex-wrap items-center gap-3"><div className="flex flex-wrap gap-1 rounded-lg bg-[var(--bg-elevated)] p-1">{roles.map((role) => <button key={role} aria-pressed={roleFilter === role} onClick={() => setRoleFilter(role)} className={`rounded-md px-3 py-1.5 text-xs ${roleFilter === role ? 'bg-[var(--bg-surface)] font-medium text-[var(--accent)] shadow-sm' : 'text-[var(--fg-secondary)]'}`}>{roleLabels[role]} <span className="ml-1 opacity-60">{draft.models.filter((model) => model.role === role).length}</span></button>)}</div><button disabled={draft.providers.length === 0 || saving} onClick={() => setEditing({ id: crypto.randomUUID(), providerId: draft.providers.find((provider) => provider.enabled)?.id ?? draft.providers[0]?.id ?? '', role: roleFilter, modelName: '', displayName: '', ...(roleFilter === 'embedding' ? { maxBatchSize: 16 } : {}) })} className={`${primaryButtonClass} ml-auto`}><Plus size={15} />添加模型</button></div>
        {draft.providers.length === 0 && <p className="text-xs text-[var(--warning)]">请先在模型服务商中添加一个服务商。</p>}
        <div className="space-y-3">{draft.models.filter((model) => model.role === roleFilter).map((model) => <article key={model.id} className="flex items-center gap-4 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5"><div className="min-w-0 flex-1"><h3 className="truncate text-sm font-semibold">{model.displayName || model.modelName}</h3><p className="mt-1 break-all font-mono text-xs text-[var(--fg-muted)]">{model.modelName}</p><p className="mt-2 text-xs text-[var(--fg-secondary)]">{draft.providers.find((provider) => provider.id === model.providerId)?.name}{model.role === 'embedding' && ` · ${model.embeddingDim ?? '未设置'} 维 · 批大小 ${model.maxBatchSize ?? 16}`}{model.role === 'llm' && model.contextWindow && ` · 上下文 ${model.contextWindow.toLocaleString()}`}{model.role === 'llm' && model.temperature !== undefined && ` · Temperature ${model.temperature}`}</p></div><button disabled={saving} title="编辑模型" aria-label={`编辑 ${model.displayName}`} onClick={() => setEditing(model)} className="rounded-lg p-2 text-[var(--fg-secondary)] hover:bg-[var(--bg-elevated)]"><Pencil size={17} /></button><button disabled={saving} title="删除模型" aria-label={`删除 ${model.displayName}`} onClick={() => setRemoving({ type: 'model', id: model.id, name: model.displayName || model.modelName })} className="rounded-lg p-2 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--danger)]"><Trash2 size={17} /></button></article>)}{!draft.models.some((model) => model.role === roleFilter) && <div className="rounded-xl border border-dashed border-[var(--border-strong)] py-12 text-center text-sm text-[var(--fg-muted)]">尚未注册{roleLabels[roleFilter]}，可手动添加或从服务商拉取。</div>}</div>
      </div>}
      {section === 'storage' && <StoragePanel />}
      {section === 'about' && <AboutPanel />}
    </div></div>
    {editing && <ModelEditor key={editing.id} model={editing} providers={draft.providers} onSave={saveModel} onClose={() => setEditing(null)} />}
    {removing && <ModalFrame title={removing.type === 'provider' ? '删除服务商' : '删除模型'} onClose={() => setRemoving(null)}><p className="text-sm leading-relaxed">确定删除 {removing.name}？{removing.type === 'provider' && '该服务商下注册的模型也会一并移除。'}关联的默认模型选择会被清空，使用这些模型的知识库或问答需要重新配置。</p><div className="mt-6 flex justify-end gap-2"><button onClick={() => setRemoving(null)} className={secondaryButtonClass}>取消</button><button onClick={remove} className="rounded-lg bg-[var(--danger)] px-4 py-2 text-sm text-white">删除</button></div></ModalFrame>}
  </section>;
}
