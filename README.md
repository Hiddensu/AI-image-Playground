<div align="center">

<img src="public/pwa-icon.svg" alt="AI-image-Playground" width="128" height="128">

# AI-image-Playground

[![GitHub stars](https://img.shields.io/github/stars/Hiddensu/AI-image-Playground?style=flat-square&color=eab308)](https://github.com/Hiddensu/AI-image-Playground/stargazers)
[![License](https://img.shields.io/badge/license-AGPL--3.0--only-10b981?style=flat-square)](LICENSE)
[![Rust](https://img.shields.io/badge/Rust-Tauri%202-000000?style=flat-square&logo=rust&logoColor=white)](https://tauri.app/)
[![React](https://img.shields.io/badge/React-19-20232A?style=flat-square&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

**基于 [GPT Image Playground](https://github.com/CookSleep/gpt_image_playground) 魔改的 AI 图片流水线工作台**

用 **Rust + Tauri 2 GUI** 打造的跨平台桌面应用：批量流水线生图、提示词优化、提示词库、批注编辑，一站完成电商图与日常 AI 出图。

简体中文 | [English](README.en.md)

</div>

---

## ✨ 这个版本改了什么

AI-image-Playground 不是从零重写，而是在 [CookSleep/gpt_image_playground](https://github.com/CookSleep/gpt_image_playground)（MIT）基础上深度定制，保留了原有的多供应商生图、Agent 多轮对话、画板标注、遮罩编辑、本地存储等全部能力，并新增了围绕「批量出图工作流」的四项核心功能：

| 新功能 | 说明 |
| --- | --- |
| **流水线生图** | 一次配置多行任务，每行可独立设置参考图、提示词和模型参数；支持默认提示词一键填满、多参考图编号引用、并发生成与动态调度，结果直接回填到对应行 |
| **提示词优化** | 复用 Agent 文本模型配置，一键把简单描述扩展成专业的生图提示词；每行独立按钮，优化结果直接覆盖原提示词；未配置文本模型时不显示按钮 |
| **提示词管理** | 本地提示词库，单一分类 + 多标签；支持搜索、收藏、排序、新建/编辑/删除；点击卡片直接替换当前提示词并可撤销，也支持追加；内置 **31 条电商图提示词**（主图、详情页、模特图、场景图、局部修改） |
| **批注编辑** | 类似 EditHere 的批注式改图：在图片上框选、圈选或画箭头并写下修改意见，自动生成带标注的叠加图和结构化修改指令；历史输出图与流水线参考图右键均可进入，提交后回填流水线等待确认生成 |

### 其他改进

- **独立历史界面**：历史生图记录从流水线中分离，入口在流水线工具栏；支持来源、状态、收藏筛选与搜索，支持收藏、复用配置和「批注编辑」。
- **重启空白流水线**：关闭重开后流水线回到干净初始状态，不再残留上次的参考图、提示词与结果；历史数据仍保留在「历史」中。
- **更轻的安装包**：默认构建不再打包约 30MB 未使用的本地字体（内置字体改走 CDN 或系统字体），Rust 发布构建开启 LTO、体积优化与符号剥离；前端首屏样式与 KaTeX/Streamdown 按需加载。
- **纯本地数据**：任务、图片、提示词库、配置全部保存在本机（IndexedDB / SQLite），不上传云端。

## 📦 下载与安装

前往 [Releases](https://github.com/Hiddensu/AI-image-Playground/releases) 下载最新版本 `v0.1.0`：

| 平台 | 架构 | 文件 |
| --- | --- | --- |
| macOS | Apple Silicon（arm64） | `AI-image-Playground_0.1.0_macos_arm64.dmg` |
| macOS | Intel（x64） | `AI-image-Playground_0.1.0_macos_x64.dmg` |
| Windows | x86-64 | `AI-image-Playground_0.1.0_windows_x64_setup.exe` |
| Windows | arm64 | `AI-image-Playground_0.1.0_windows_arm64_setup.exe` |
| Linux | x86-64（Debian / Ubuntu） | `AI-image-Playground_0.1.0_linux_x64.deb` |
| Linux | x86-64（Fedora / RHEL / openSUSE） | `AI-image-Playground_0.1.0_linux_x64.rpm` |
| Linux | x86-64（Arch / Manjaro） | `AI-image-Playground_0.1.0_linux_x64.pkg.tar.zst` |
| Linux | x86-64（通用免安装） | `AI-image-Playground_0.1.0_linux_x64.AppImage` |

> macOS 安装包为本地构建并 ad-hoc 签名，首次打开若提示「无法验证开发者」，请在「系统设置 → 隐私与安全性」中点击「仍要打开」，或执行 `xattr -dr com.apple.quarantine /Applications/AI-image-Playground.app`。
>
> Windows 安装包未做代码签名，SmartScreen 可能提示未知发布者，选择「更多信息 → 仍要运行」即可。
>
> Linux 安装包为 x86-64，依赖 GTK 3 与 WebKit2GTK 4.1（`.deb` / `.rpm` 会由包管理器自动安装）；`.deb` 用 `sudo apt install ./xxx.deb`，`.rpm` 用 `sudo dnf install ./xxx.rpm`，`.pkg.tar.zst` 用 `sudo pacman -U xxx.pkg.tar.zst`；AppImage 需先 `chmod +x` 再运行。

## 🔧 技术栈

- **桌面端与系统能力：Rust + Tauri 2（GUI 应用框架）**
  - 窗口管理、原生菜单、单实例、深链、剪贴板、系统通知、文件对话框、系统代理、HTTP 请求与流式响应
  - SQLite（`rusqlite`）本地存储、图片与缩略图缓存、数据目录迁移
  - 命令行工具（CLI）与 AI 工具 Skill
- **界面：React 19 + TypeScript + Vite + Tailwind CSS + Zustand**
  - WebView 内渲染，前后端通过 Tauri IPC 通信
  - 中英文双语（i18n），支持浅色 / 深色 / 跟随系统
- **打包：Tauri Bundler**
  - macOS：`.app` / `.dmg`（arm64、x86_64）
  - Windows：NSIS 安装包（x86_64、arm64）

## 🚀 本地开发与构建

环境要求：Node.js 20+、Rust stable、对应平台的 Tauri 2 依赖（macOS 需 Xcode Command Line Tools；Windows 需 Visual Studio Build Tools 与 WebView2）。

```bash
# 安装前端依赖
npm install

# 开发模式（Tauri 桌面端）
npm run tauri:dev

# 仅启动前端开发服务
npm run dev

# 构建当前平台桌面安装包
npm run tauri:build

# 运行类型检查与单元测试
npx tsc --noEmit
npm test
```

### macOS 双架构打包

```bash
# Apple Silicon
npm run build
npx tauri build --target aarch64-apple-darwin --bundles app --config src-tauri/tauri.macos.conf.json

# Intel
npm run build
npx tauri build --target x86_64-apple-darwin --bundles app --config src-tauri/tauri.macos.conf.json
```

### 体积优化开关

默认构建不打包 `fonts/` 下的本地字体。如需离线内置字体，构建时设置 `VITE_BUILTIN_FONT_SOURCE=local` 即可重新打包本地字体资源。

## 📁 目录结构

```text
.
├─ src/                    # 前端源码（React + TypeScript）
│  ├─ components/          # 通用组件、设置页、批注编辑器、提示词库弹窗
│  ├─ features/board/      # 流水线工作台（数据、调度、动作、组件）
│  ├─ features/prompts/    # 本地提示词库（仓库、内置词条、应用与撤销）
│  ├─ lib/promptOptimizer/ # 提示词优化（复用 Agent 文本模型）
│  ├─ providers/           # 各图片服务商适配
│  └─ locales/             # 中英文文案
├─ src-tauri/              # Rust 桌面端（Tauri 2）
│  ├─ src/                 # 存储、HTTP、更新、CLI、数据目录等
│  ├─ resources/skills/    # 内置 AI 工具 Skill
│  └─ windows/             # NSIS 安装脚本
├─ fonts/                  # 可选本地字体（默认不打入安装包）
├─ public/                 # 静态资源、PWA 清单、公告
├─ scripts/                # 构建与校验脚本
├─ NOTICE.md               # 版权与许可声明
└─ LICENSE                 # AGPL-3.0-only
```

## 🧩 数据存储位置

- **macOS**：`~/Library/Application Support/com.hiddensu.ai-image-playground/`（首次启动会自动从更名前的 `com.cooksleep.gpt-image-playground/` 迁移原有数据）
- **Windows**：默认在安装目录下的 `data/`，可在设置中更改保存位置
- 任务、图片、提示词库、配置均保存在本机；可在「设置 → 数据管理」导出备份。

## ❤️ 支持作者

如果这个项目对你有帮助，欢迎在 [爱发电](https://ifdian.net/a/sunny5143) 赞助作者，或到 [GitHub Issues](https://github.com/Hiddensu/AI-image-Playground/issues) 反馈问题。

## 📄 许可与致谢

本项目整体以 **AGPL-3.0-only** 许可发布，详见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)。

- 上游项目：[GPT Image Playground](https://github.com/CookSleep/gpt_image_playground)（MIT，Copyright (c) 2026 CookSleep）。本项目的窗口框架、供应商适配、Agent、存储与桌面端能力来自该项目，版权归原作者所有。
- 提示词优化模板与流程参考并改写自 [Prompt Optimizer](https://github.com/linshenkx/prompt-optimizer)（AGPL-3.0-only，Copyright (C) 2025 linshenkx）。
- 本项目在此基础上新增了流水线工作台、提示词优化入口、本地提示词库、批注编辑、历史界面与多平台构建等定制功能。

如果你基于本项目继续二次开发或分发，请保留上述上游署名与 AGPL-3.0 许可声明。
