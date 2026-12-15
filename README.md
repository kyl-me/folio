<p align="center">
  <img src="public/logo.svg" width="84" alt="Folio" />
</p>

<h1 align="center">Folio</h1>

<p align="center">
  <strong>读自己的书，问书里的事，回到原文核对。</strong><br/>
  本地电子书阅读器与知识库工作台
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#阅读与问答">阅读与问答</a> ·
  <a href="#支持的格式">支持的格式</a> ·
  <a href="#模型服务">模型服务</a> ·
  <a href="#功能测试">测试报告</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/library-dark.jpg">
  <img src="screenshots/library-light.jpg" width="100%" alt="Folio 书库，两排示例书籍展示封面、阅读进度和分类标签">
</picture>

Folio 是一款基于 Tauri 2 的桌面应用。把 EPUB、PDF 或文本文件拖进书库，就可以离线阅读、搜索和做笔记。想跨章节查资料时，把书加入知识库，连接模型即可提问。回答中的引用能带你回到对应段落。

无需注册账号。书籍、笔记和索引保存在本机。使用远程模型时，相关文本会发送给所选服务商，详见[模型服务](#模型服务)。

## 阅读与问答

### 边读边记

读《西游记》第一回，给开篇诗句加上高亮，在旁边记下对“覆载”的理解。打开笔记面板可以按标记类型筛选，点击摘录就能回到原文。读完后，还可以把批注和书签导出为 Markdown。

![羊皮纸主题的阅读器，左侧列出三条笔记，正文中对应两处高亮和一处下划线](screenshots/annotations.png)

### 带着问题查书

**孙悟空在东海龙宫取得的如意金箍棒重多少斤？** 在单书问答中，Folio 找到了第三回和另外两回的相关段落。点击回答中的 `[1]`，就能跳到第三回核对出处。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/answers-dark.png">
  <img src="screenshots/answers-light.png" width="100%" alt="问答工作台回答一万三千五百斤，并展示来自第三回、第八十八回和第五十六回的三条引用">
</picture>

### 用原文交叉核对

在书内搜索“一万三千五百斤”，这个版本的《西游记》共有 4 处匹配。选中一条结果，就能在上下文里看清这句话是谁说的、发生在哪一回。书内搜索可离线使用。

![午夜主题的书内搜索，左边是匹配列表，右边定位到第三回金箍棒上的铭文](screenshots/search.png)

<sub>截图来自 Windows 桌面版。书库使用示例数据和专为演示绘制的封面，问答来自真实 API 测试。仓库不附带电子书。</sub>

## 功能一览

| 场景 | 支持的操作 |
| --- | --- |
| 整理书库 | 批量导入、扫描文件夹、按内容去重、提取封面和元数据，按作者、标签、格式或阅读状态查找 |
| 调整阅读体验 | 多书标签、目录跳转、进度恢复、分页或滚动、单双栏切换、6 套主题，以及字体、行距和页边距调节 |
| 整理批注 | 高亮、下划线、波浪线、书签和笔记，支持 Markdown 导出 |
| 建立知识库 | 选择段落父子分段、章节全文父子分段或单层分段，后台批量索引、取消、重建和缓存向量 |
| 检查检索结果 | 全文检索、向量检索、混合检索（RRF 或加权）、模型重排、召回测试与历史记录 |
| 向书提问 | 选中文字从阅读侧栏提问，或在工作台选择单书、全库问答。支持流式输出、引用跳转和会话管理 |

**防剧透**适用于单书问答。开启后，Folio 按阅读进度筛选完整已读片段，并停止附带旧对话。无法确定章内位置时，只检索前面的章节。模型仍可能根据自身知识透露后续情节。

## 支持的格式

| 格式 | 说明 |
| --- | --- |
| EPUB | 目录、排版、书内搜索与批注 |
| PDF | 使用 PDF.js 渲染，带文本层的 PDF 支持文字搜索和批注 |
| MOBI / AZW3 / AZW | Kindle 格式（无 DRM） |
| FB2 / CBZ | FictionBook 和漫画压缩包 |
| TXT | 自动识别 UTF-8 / GB18030 编码，并按“第 X 章”等标题自动切分章节 |
| Markdown（`.md` `.markdown`） | 支持 GFM 表格和代码块，读取 front matter 中的标题和作者，并按标题切分章节 |
| HTML（`.html` `.htm` `.xhtml`） | 按标题切分章节；导入时清除脚本，并将本地图片内嵌到书库副本中 |

## 功能测试

2026-12-15 在 Windows 11 上验证了 Folio 0.1.0。前端 23 项、Rust 17 项自动化测试全部通过。

| 报告 | 主要结果 |
| --- | --- |
| [桌面端功能与回归测试](docs/functional-tests.md) | 首轮 30 条用例中，24 条通过、3 条失败、3 条部分验证。修复后专项复测了删除确认、重排、书签和防剧透等场景。 |
| [《西游记》检索与问答实测](docs/retrieval-benchmark.md) | 全书生成 1,050 个向量。混合检索加重排后，10 道题都在前三条结果中找到了目标回目里含核对词的片段。另完成 10 次真实流式问答。 |

## 模型服务

只阅读和做批注时可以跳过模型配置。首次使用问答时，先在 **设置 → 模型服务商** 中添加服务商和模型，再创建知识库、加入书籍，待索引完成后进入智能问答。

- **LLM** 负责生成回答。
- **Embedding** 用于向量和混合检索。仅全文检索的知识库可以跳过这一步。
- **Rerank** 可选，用于给候选片段重新排序。服务不可用时，应用会提示降级并保留本地排序结果。


| 类型 | 使用的接口 |
| --- | --- |
| OpenAI 兼容 | `/models`、`/embeddings`、`/rerank`、`/chat/completions` |
| Ollama | `/api/tags`、`/api/embed`、`/api/rerank`、`/api/chat` |

百炼的文本重排使用原生接口 `/api/v1/services/rerank/text-rerank/text-rerank`。其他 OpenAI 兼容服务沿用 `/rerank`。

设置页内置 OpenAI、DeepSeek、硅基流动、阿里云百炼和本地 Ollama 的预设。添加服务商后，可以拉取模型列表，并把模型注册为 **LLM**、**Embedding** 或 **Rerank**。注册 Embedding 模型时需要填写向量维度，非对称模型（如 E5）还可以设置 Query / Document 前缀。

> 模型请求由 Rust 后端代理。使用远程服务时，相关书籍片段和问题会发送给所选服务商。API Key 保存在本机的 `settings.json` 中，请勿提交该文件。

## 快速开始

### 环境要求

- [Node.js](https://nodejs.org) 20 或更高版本
- [Rust](https://www.rust-lang.org/tools/install) stable 版本
- Windows：Microsoft C++ 生成工具和 WebView2（Windows 10/11 通常已自带 WebView2）
- 其他平台的依赖请参考 [Tauri 环境配置](https://tauri.app/start/prerequisites/)

### 开发

```bash
git clone https://github.com/kyl-me/folio.git
cd folio
npm ci
npm run tauri dev
```

### 打包

```bash
npm run tauri build
```

Windows 下的默认输出目录为 `src-tauri/target/release/`。

- `folio.exe`：可以直接运行的可执行文件
- `bundle/nsis/Folio_<version>_x64-setup.exe`：安装包

### 运行自动化测试

```bash
npm run typecheck              # TypeScript 类型检查
npm test                       # 前端单元测试（Vitest）
cd src-tauri && cargo test     # Rust 单元测试
```

## 数据存储

Folio 默认将书库和设置保存在 `folio-data` 目录中。数据目录按以下顺序确定。

1. 环境变量 `FOLIO_DATA_DIR`
2. 开发模式下使用项目根目录中的 `folio-data/`
3. 如果可执行文件所在目录可写（便携使用），使用该目录下的 `folio-data/`
4. 以上都不满足时，使用系统的应用数据目录

> 当前版本会刻意避免把数据写到 C 盘。请在 **设置 → 存储与外观** 中查看实际使用的目录。

```
folio-data/
├── books/          # 导入的书籍副本（以内容哈希命名）
├── covers/         # 封面缩略图
├── folio.db        # SQLite：书库、批注、知识库、分段、向量、FTS5 索引、对话
└── settings.json   # 模型服务商、模型注册表、阅读与界面设置
```

## 项目结构

```
folio/
├── docs/                     # 功能回归与检索问答测试报告
├── screenshots/              # README 截图
├── src/                      # 前端（React + TypeScript + Tailwind CSS 4）
│   ├── components/
│   │   ├── library/          # 书库、导入、书籍详情
│   │   ├── reader/           # 阅读器、目录、批注、书内搜索、排版
│   │   ├── knowledge/        # 知识库工作台：文档、分段、召回测试、设置
│   │   ├── qa/               # 问答工作台、阅读页 AI 侧栏、引用
│   │   ├── settings/         # 模型服务商、模型注册表、存储、关于
│   │   └── layout/
│   ├── services/             # 书籍加载、分块、索引、检索、模型客户端、Tauri IPC
│   ├── stores/               # Zustand 状态
│   ├── types/
│   └── libs/foliate-js/      # 内置的 foliate-js（MIT）
├── public/vendor/pdfjs/      # PDF.js 运行时资源
└── src-tauri/                # 后端（Rust）
    └── src/
        ├── commands.rs       # Tauri 命令
        ├── db.rs             # SQLite 结构、FTS5、分段与向量存储
        ├── retrieval.rs      # 向量、全文、混合检索与防剧透过滤
        ├── storage.rs        # 文件导入、元数据、封面、数据目录
        └── http_proxy.rs     # 模型 API 代理（含流式与取消）
```

## 技术栈

- **桌面框架**：Tauri 2，Rust 后端
- **前端**：React 19、TypeScript、Vite、Tailwind CSS 4、Zustand、lucide-react
- **阅读渲染**：foliate-js、PDF.js、marked（Markdown 渲染）
- **存储与检索**：SQLite（rusqlite，bundled）+ FTS5；向量以 BLOB 形式保存，用余弦相似度检索
- **网络**：reqwest；SSE / NDJSON 流式输出转发到前端 Channel

## 致谢

- [foliate-js](https://github.com/johnfactotum/foliate-js)：电子书解析与渲染（MIT）
- [PDF.js](https://github.com/mozilla/pdf.js)：PDF 渲染（Apache-2.0）
- [Readest](https://github.com/readest/readest)：阅读器交互设计参考
- [Dify](https://github.com/langgenius/dify)：知识库与检索设计参考
- [Tauri](https://tauri.app)、[React](https://react.dev)、[SQLite](https://www.sqlite.org)、[marked](https://marked.js.org)、[Lucide](https://lucide.dev)

## 许可证

本项目源代码采用 [MIT 许可证](LICENSE)。第三方组件分别遵循各自的许可证，详见 `src/libs/foliate-js/LICENSE` 和 `public/vendor/pdfjs/` 中的 LICENSE 文件。
