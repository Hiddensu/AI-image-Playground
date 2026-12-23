## v0.1.0（2026-12-23）

### 新增

- **改名与品牌升级**：应用正式更名为 **AI-image-Playground**，版本号重置为 0.1.0；安装包、窗口标题、关于页、更新与反馈入口全部切换至全新品牌。
- **Linux 安装包**：新增 x86-64 的 `.deb`、`.rpm`、`.pkg.tar.zst`（Arch）与 `.AppImage` 四种格式，覆盖 Debian/Ubuntu、Fedora/RHEL/openSUSE、Arch/Manjaro 及通用免安装场景。
- **流水线生图**：多行批量任务，支持每行独立参考图与提示词、默认提示词一键填满、多参考图编号引用、并发动态调度，结果直接回填到对应行。
- **提示词优化**：复用 Agent 文本模型配置，每行一键优化并直接覆盖提示词；未配置文本模型时自动隐藏按钮。
- **提示词管理**：本地提示词库，单一分类 + 多标签，支持搜索、收藏、排序、新建/编辑/删除、一键替换与撤销、追加；内置 31 条电商图提示词。
- **批注编辑**：历史输出图与流水线参考图均可右键进入批注编辑器，支持框选、圈选、箭头并填写修改意见，自动生成标注叠加图与结构化修改指令，回填流水线等待手动确认生成。
- **独立历史界面**：历史生图记录从流水线分离，支持来源/状态/收藏筛选、搜索、收藏、复用配置与批注编辑。

### 优化

- 默认构建不再打包约 30MB 未使用的本地字体，安装包显著缩小。
- KaTeX / Streamdown 样式改为按需加载，减轻首屏负担。
- Rust 发布构建开启 LTO、体积优化、符号剥离与 panic abort，提升启动速度并减小二进制体积。

### 修复

- 修复重启后流水线残留上次参考图、提示词与成品图的问题，重开后回到干净的初始界面。
- 修复历史页收藏、复用配置、编辑输出按钮失效的问题。
- 修复 Agent 文本模型无法添加 API 地址与密钥的问题。

---

## v0.1.0 (2026-12-23)

### Added

- **Rebrand**: renamed to **AI-image-Playground** with version reset to 0.1.0; installers, window title, About page, update and feedback links now use the new brand.
- **Linux packages**: added x86-64 builds for `.deb`, `.rpm`, `.pkg.tar.zst` (Arch) and `.AppImage`, covering Debian/Ubuntu, Fedora/RHEL/openSUSE, Arch/Manjaro and portable use.
- **Pipeline generation**: multi-lane batch tasks with per-lane reference images and prompts, fill-all default prompt, numbered multi-image references, concurrent scheduling and per-lane results.
- **Prompt optimization**: reuses the Agent text-model profile, one-click optimize per lane with in-place overwrite; button hidden when no text model is configured.
- **Prompt library**: local library with category + tags, search, favorites, sorting, create/edit/delete, replace-with-undo and append; includes 31 e-commerce prompts.
- **Annotation editing**: available from history outputs and pipeline reference images; draw boxes, circles or arrows with edit notes, export an annotated overlay plus a structured edit prompt into the pipeline for manual generation.
- **Dedicated History view**: filter by source/status/favorites, search, favorite, reuse settings and annotate.

### Improved

- Default builds no longer bundle ~30MB of unused local fonts, significantly shrinking the installer.
- KaTeX / Streamdown styles are loaded on demand to reduce startup work.
- Rust release builds now use LTO, size optimization, symbol stripping and panic abort for a smaller, faster binary.

### Fixed

- Pipeline no longer restores previous reference images, prompts or outputs after restart.
- Fixed broken favorite, reuse-settings and edit-output actions in History.
- Fixed missing UI for adding/editing Agent text-model API URL and key.
