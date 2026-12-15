<p align="center">
  <img src="public/logo.svg" width="112" alt="Folio logo" />
</p>

<h1 align="center">Folio</h1>

<p align="center">
  本地电子书阅读器 + 知识库工作台<br/>
  在本机读书、做笔记，把书库变成可检索、可问答的私人知识库
</p>

<p align="center">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" />
  <img alt="Rust" src="https://img.shields.io/badge/Rust-stable-000000?logo=rust" />
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-FTS5-003B57?logo=sqlite" />
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows-0078D6?logo=windows" />
</p>

---

Folio 是一个基于 [Tauri 2](https://tauri.app) 的桌面应用，由两部分组成：

- **阅读器**：交互参考 [Readest](https://github.com/readest/readest)，基于 [foliate-js](https://github.com/johnfactotum/foliate-js) 渲染。没有账号、云同步、TTS 和翻译，所有数据保存在本地。
- **知识库工作台**：设计参考 [Dify](https://github.com/langgenius/dify) 的知识库。可以将书库中的书籍加入知识库，连接 Embedding / Rerank 模型构建混合检索，再接入 LLM 进行带引用的问答。

## 截图

**书库**：自动提取封面与元数据，按格式、阅读状态筛选

![书库](screenshots/书库.png)

**阅读器**：分页与滚动双模式，目录、批注、书内搜索与排版调节

![阅读器](screenshots/阅读.png)

**知识库问答**：混合检索召回原文，流式回答并附带可跳转的引用来源

![知识库问答](screenshots/问答.png)

## 功能

### 📚 书库与阅读

- 导入单个文件、批量导入、扫描文件夹或拖拽导入。基于内容哈希去重，自动提取元数据与封面。
- 支持按格式和阅读状态筛选、搜索书名/作者/标签，并可切换网格或列表视图。
- 支持多书标签页、目录、进度条与阅读位置恢复，可在分页和滚动模式、单栏和双栏之间切换。
- 提供 6 套阅读主题，可调节字体、字号、行距和页边距。
- 支持书内全文搜索，搜索结果在正文中高亮显示。
- 支持高亮、下划线、波浪线、笔记和书签，提供批注面板，可将批注导出为 Markdown。
- 选中文本后可以直接向 AI 提问。

### 🧠 知识库

- 可创建多个知识库，并为每个知识库单独选择 Embedding 模型、分段方式和检索参数。
- 分段模式包括**段落父子分段**、**章节全文父子分段**和**单层分段**。每个分段保存 CFI 位置，可以跳回原文对应位置。
- 检索方式包括向量检索、全文检索（SQLite FTS5，针对中文做了单字和双字切分）以及混合检索（RRF / 加权分数）。
- Rerank 模型重排失败时，会自动降级为本地排序并显示提示。
- 支持后台批量索引、取消、重建索引和 Embedding 缓存。可以浏览、启用、停用、编辑或删除分段。
- 提供召回测试面板，并保存召回测试历史。

### 💬 智能问答

- 可在整个知识库中问答，也可以只针对单本书提问。回答以流式方式输出，并附带引用标记，点击引用可跳转到原文并高亮显示。
- **防剧透**：单书问答可按阅读进度过滤未读片段。开启后不会向模型附带旧对话。
- 会话可以保存、重命名和删除。每次提问前可以临时调整检索参数。
- 阅读页的侧栏中也提供 AI 问答。

### 支持的格式

| 格式 | 说明 |
| --- | --- |
| EPUB | 完整支持 |
| PDF | 基于 PDF.js，包含文本层，支持搜索和批注 |
| MOBI / AZW3 / AZW | Kindle 格式（无 DRM） |
| FB2 / CBZ | FictionBook 和漫画压缩包 |
| TXT | 自动识别 UTF-8 / GB18030 编码，并按“第 X 章”等标题自动切分章节 |
| Markdown（`.md` `.markdown`） | 支持 GFM 表格和代码块，读取 front matter 中的标题和作者，并按标题切分章节 |
| HTML（`.html` `.htm` `.xhtml`） | 按标题切分章节；导入时清除脚本，并将本地图片内嵌到书库副本中 |

## 功能测试

2026-12-15 在 Windows 11 上测试了 Folio 0.1.0。桌面端首轮执行 30 条用例，覆盖书籍导入、进度恢复、批注导出、知识库索引和流式问答。修复后重点复测了删除确认、模型重排、书签和防剧透。自动化检查通过了 23 项前端测试和 17 项 Rust 测试。

以《西游记》全书为例，1,050 个子块完成向量索引后，使用混合检索和模型重排，10 道题的前三条结果都找到了目标回目中包含核对词的片段。另做了 10 次真实 API 问答，验证了引用跳转和同一回内的防剧透行为。

- [桌面端功能与回归报告](docs/functional-tests.md) 按用例列出首测结果、修复后表现和待验证项。
- [《西游记》检索与问答实测](docs/retrieval-benchmark.md) 记录模型参数、十道原题、检索对比和引用证据。

## 模型服务

在 **设置 → 模型服务商** 中添加服务商。目前支持两种接口：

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
npm install
npm run tauri dev
```

### 打包

```bash
npm run tauri build
```

产物位于 `src-tauri/target/release/`：

- `folio.exe`：可以直接运行的可执行文件
- `bundle/nsis/Folio_<version>_x64-setup.exe`：安装包

### 运行自动化测试

```bash
npm run typecheck              # TypeScript 类型检查
npm test                       # 前端单元测试（Vitest）
cd src-tauri && cargo test     # Rust 单元测试
```

## 数据存储

所有数据都保存在名为 `folio-data` 的目录中，按以下顺序确定其位置：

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
