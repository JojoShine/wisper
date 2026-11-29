# Wisper

一款专为个人深度学习打造的 **检索驱动型（Retrieval-First）** 跨端桌面知识库应用，基于 **Tauri v2 + Rust + React + TypeScript + CodeMirror 6** 构建，遵循 Apple HIG 极简美学与 Local-First 纯本地 Markdown 存储原则。

## 核心特性

- **以搜代建（`⌘K / Ctrl+K`）**：毫秒级精确检索（SQLite FTS5）与语义检索（`?` / `Tab`）合一；`↵` 打开或直接新建，`⇧↵` 末尾追加速记，`⌥Space` 就地透视。
- **就地透视（Inline Peek）**：点击 `[[双链]]` 或按 `⌥Space / Alt+Space` 在当前段落下方展开内联可编辑浮窗，`Esc` 收起自动落盘，不打断心流。
- **静默联想（低语面板 Whisper）**：后台基于段落语义推送 Top 3 相关历史片段，支持一键拖入编辑区生成 `[[双链]]`。
- **完整 Markdown 实时预览**：支持标题、列表、交互式任务列表、引用、表格、代码块、**KaTeX 数学公式**与 **Mermaid 图表**。
- **掌握度追踪与 AI 主动回忆**：目录树 `○ 待掌握` / `◐ 学习中` / `● 已掌握` 状态追踪与筛选，搭配 `⌘J` 提炼要点、费曼检验、场景出题与前置盲区一键建链。
- **纯本地可迁移**：标准 `.md` + YAML Frontmatter，索引库与知识库分离，天然兼容 iCloud Drive、OneDrive、Git 与 Syncthing。

## 本地开发

```bash
pnpm install
pnpm tauri dev
```

## 构建与 OSS 版本发布

仓库已配置双平台 GitHub Actions（[.github/workflows/release.yml](.github/workflows/release.yml)）：
- 自动构建 **macOS Apple Silicon (`aarch64` DMG)**、**macOS Intel (`x86_64` DMG)** 与 **Windows (`x86_64` NSIS EXE)**。
- 推送 `v*` 标签（如 `git tag v0.1.0 && git push origin v0.1.0`）或在 Actions 页面手动触发 `workflow_dispatch` 时，自动上传版本包与 `Download/wisper/releases/latest.json` 至阿里云 OSS。

### 需在仓库 Settings → Secrets and variables → Actions 中配置的 Secrets

| Secret | 说明 |
| :--- | :--- |
| `OSS_REGION` | 阿里云 OSS Region（如 `oss-cn-hangzhou`） |
| `OSS_BUCKET` | OSS Bucket 名称 |
| `OSS_ENDPOINT` | OSS 访问域名（含 `https://`） |
| `OSS_ACCESS_KEY_ID` | OSS AccessKey ID |
| `OSS_ACCESS_KEY_SECRET` | OSS AccessKey Secret |
| `DOWNLOAD_ORIGIN` | （可选）自定义下载 CDN 域名，默认回落 `OSS_ENDPOINT` |
