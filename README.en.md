<div align="center">

<img src="public/pwa-icon.svg" alt="AI-image-Playground" width="128" height="128">

# AI-image-Playground

[![License](https://img.shields.io/badge/license-AGPL--3.0--only-10b981?style=flat-square)](LICENSE)
[![Rust](https://img.shields.io/badge/Rust-Tauri%202-000000?style=flat-square&logo=rust&logoColor=white)](https://tauri.app/)
[![React](https://img.shields.io/badge/React-19-20232A?style=flat-square&logo=react&logoColor=61DAFB)](https://react.dev/)

**An AI image pipeline workbench forked from [GPT Image Playground](https://github.com/CookSleep/gpt_image_playground)**

Built with **Rust + Tauri 2 GUI**: batch pipeline generation, prompt optimization, prompt library and annotation editing for e-commerce and everyday AI imagery.

[简体中文](README.md) | English

</div>

---

## ✨ What's new in this fork

AI-image-Playground keeps the upstream capabilities (multi-provider image generation, Agent conversations, canvas/mask editing, local storage) and adds four workflow features:

| Feature | Description |
| --- | --- |
| **Pipeline generation** | Multiple lanes with per-lane reference images, prompts and parameters; default-prompt fill-all, numbered multi-image references, concurrent scheduling, results attached to each lane |
| **Prompt optimization** | Reuses the Agent text-model profile to expand short prompts into professional image prompts; one button per lane, result overwrites the prompt in place; hidden when no text model is configured |
| **Prompt library** | Local library with single category + multiple tags, search, favorites, sorting, create/edit/delete; click a card to replace the lane prompt with undo, or append; ships with **31 e-commerce prompts** (main images, detail pages, model shots, scenes, local edits) |
| **Annotation editing** | EditHere-style annotation workflow: draw boxes, circles or arrows and describe the changes; exports an annotated overlay image plus a structured edit prompt, fills it into the pipeline and waits for manual generation. Works for history outputs and pipeline reference images |

Other improvements: a dedicated History view, a clean blank pipeline after restart, lazy-loaded heavy front-end assets, no bundled 30MB local fonts in default builds, and Rust release builds with LTO/strip/size optimization.

## 📦 Downloads

See [Releases](https://github.com/Hiddensu/AI-image-Playground/releases) for `v0.1.0`:

- `AI-image-Playground_0.1.0_macos_arm64.dmg` (Apple Silicon)
- `AI-image-Playground_0.1.0_macos_x64.dmg` (Intel Mac)
- `AI-image-Playground_0.1.0_windows_x64_setup.exe`
- `AI-image-Playground_0.1.0_windows_arm64_setup.exe`
- `AI-image-Playground_0.1.0_linux_x64.deb` (Debian / Ubuntu)
- `AI-image-Playground_0.1.0_linux_x64.rpm` (Fedora / RHEL / openSUSE)
- `AI-image-Playground_0.1.0_linux_x64.pkg.tar.zst` (Arch / Manjaro)
- `AI-image-Playground_0.1.0_linux_x64.AppImage` (portable, x86-64)

> Linux packages target x86-64 and require GTK 3 and WebKit2GTK 4.1 (installed automatically by the `.deb` / `.rpm` package managers). Install the `.deb` with `sudo apt install ./xxx.deb`, the `.rpm` with `sudo dnf install ./xxx.rpm`, the pacman package with `sudo pacman -U xxx.pkg.tar.zst`; for the AppImage run `chmod +x` first.

## 🔧 Tech stack

- **Desktop / system layer: Rust + Tauri 2 (GUI framework)** — window management, native menus, single instance, deep links, clipboard, notifications, dialogs, system proxy, HTTP streaming, SQLite storage, data-dir migration, CLI and bundled AI skills.
- **UI: React 19 + TypeScript + Vite + Tailwind CSS + Zustand** rendered in the system WebView, bilingual (zh-CN / en), light / dark themes.
- **Bundling: Tauri Bundler** — macOS `.app` / `.dmg` (arm64, x86_64), Windows NSIS installers (x64, arm64), Linux `.deb` / `.rpm` / `.pkg.tar.zst` / `.AppImage` (x86-64).

## 🚀 Development

Requires Node.js 20+, Rust stable and the platform Tauri 2 prerequisites.

```bash
npm install
npm run tauri:dev     # desktop dev mode
npm run dev           # front-end dev server only
npm run tauri:build   # build installer for current platform
npx tsc --noEmit && npm test
```

Default builds skip bundling the local fonts under `fonts/`; set `VITE_BUILTIN_FONT_SOURCE=local` if you need offline bundled fonts.

## 📄 License & credits

Released under **AGPL-3.0-only**; see [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md).

- Based on [GPT Image Playground](https://github.com/CookSleep/gpt_image_playground) (MIT, Copyright (c) 2026 CookSleep).
- Prompt optimization templates and flow are adapted from [Prompt Optimizer](https://github.com/linshenkx/prompt-optimizer) (AGPL-3.0-only, Copyright (C) 2025 linshenkx).
- Pipeline workbench, prompt library, annotation editing, History view and multi-platform packaging are additions in this fork.

If you find this project useful, consider supporting the author via [爱发电](https://ifdian.net/a/sunny5143) or reporting issues on [GitHub Issues](https://github.com/Hiddensu/AI-image-Playground/issues).
