import { useEffect, useState } from 'react';
import { BookOpen, Cpu, Database, Heart, MessagesSquare, ShieldCheck } from 'lucide-react';
import { getTauriVersion, getVersion } from '@tauri-apps/api/app';
import { isTauriRuntime } from '@/services/tauri';
import { version as packageVersion } from '../../../package.json';

const features = [
  { icon: BookOpen, title: '本地阅读', detail: 'EPUB、PDF、MOBI/AZW3、FB2、CBZ、TXT、Markdown、HTML；目录、进度、主题排版、书内搜索、高亮笔记与 Markdown 导出。' },
  { icon: Database, title: '知识库', detail: '把书库中的书加入知识库，父子分段、Embedding 向量 + 全文混合检索、Rerank 重排与召回测试。' },
  { icon: MessagesSquare, title: '智能问答', detail: '连接 OpenAI 兼容接口或本地 Ollama，流式回答并给出可跳转回原文的引用，支持防剧透。' },
];

const credits = [
  { name: 'Tauri', license: 'MIT / Apache-2.0', url: 'https://tauri.app' },
  { name: 'React', license: 'MIT', url: 'https://react.dev' },
  { name: 'foliate-js', license: 'MIT', url: 'https://github.com/johnfactotum/foliate-js' },
  { name: 'PDF.js', license: 'Apache-2.0', url: 'https://mozilla.github.io/pdf.js/' },
  { name: 'SQLite / rusqlite', license: 'Public Domain / MIT', url: 'https://www.sqlite.org' },
  { name: 'marked', license: 'MIT', url: 'https://marked.js.org' },
  { name: 'Lucide Icons', license: 'ISC', url: 'https://lucide.dev' },
];

export function AboutPanel() {
  const [version, setVersion] = useState(packageVersion);
  const [tauriVersion, setTauriVersion] = useState('');
  useEffect(() => {
    if (!isTauriRuntime()) return;
    void getVersion().then(setVersion).catch(() => undefined);
    void getTauriVersion().then(setTauriVersion).catch(() => undefined);
  }, []);

  return <div className="space-y-6">
    <section className="flex flex-col items-center rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-6 py-10 text-center">
      <img src="/logo.svg" alt="" draggable={false} className="size-24 select-none" />
      <h2 className="mt-4 text-2xl font-semibold tracking-tight">Folio</h2>
      <p className="mt-1 text-sm text-[var(--fg-secondary)]">本地电子书阅读器与知识库工作台</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2 text-xs">
        <span className="rounded-full bg-[var(--accent-soft)] px-3 py-1 font-medium text-[var(--accent)]">版本 {version}</span>
        {tauriVersion && <span className="rounded-full bg-[var(--bg-elevated)] px-3 py-1 text-[var(--fg-secondary)]">Tauri {tauriVersion}</span>}
      </div>
    </section>

    <section className="grid gap-4 md:grid-cols-3">{features.map(({ icon: Icon, title, detail }) => <article key={title} className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5"><span className="grid size-9 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]"><Icon size={18} /></span><h3 className="mt-3 text-sm font-semibold">{title}</h3><p className="mt-1.5 text-xs leading-relaxed text-[var(--fg-secondary)]">{detail}</p></article>)}</section>

    <section className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck size={17} />数据与隐私</h3>
      <p className="mt-2 text-xs leading-relaxed text-[var(--fg-secondary)]">书籍文件、阅读进度、笔记、知识库索引和对话记录都保存在本机数据目录，没有账号与云同步。只有在你使用知识库向量化、重排或问答时，相关文本才会发送到你在“模型服务商”中配置的接口；使用本地 Ollama 时数据不离开本机。</p>
    </section>

    <section className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><Cpu size={17} />开源组件</h3>
      <ul className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">{credits.map((item) => <li key={item.name} className="flex items-center justify-between gap-3 border-b border-[var(--border-color)] py-1.5 text-xs last:border-0"><span className="font-medium" title={item.url}>{item.name}</span><span className="text-[var(--fg-muted)]">{item.license}</span></li>)}</ul>
      <p className="mt-4 flex items-center gap-1.5 text-xs text-[var(--fg-muted)]"><Heart size={13} />阅读器交互参考 Readest，知识库与检索设计参考 Dify。</p>
    </section>
  </div>;
}
