# 版权与许可声明

本项目为以下开源作品的衍生作品，整体依据 **GNU Affero General Public License v3.0 only (AGPL-3.0-only)** 分发（见 `LICENSE`）。

## 上游来源

1. **GPT Image Playground** — https://github.com/CookSleep/gpt_image_playground
   - Copyright (c) 2026 CookSleep
   - 原许可：MIT License（原版权与许可声明在本衍生作品中予以保留）
   - 本项目在其基础上进行了流水线工作台、桌面端打包等定制修改。

2. **Prompt Optimizer** — https://github.com/linshenkx/prompt-optimizer
   - Copyright (C) 2025 linshenkx
   - 原许可：GNU Affero General Public License v3.0 only
   - 集成范围：`src/lib/promptOptimizer/` 下的 `image-optimize/text2image` 内置提示词模板、模板处理器（`TemplateProcessor`）与 `optimizePrompt` 优化流程，均衍生自该项目的 `packages/core/src/services/template/` 与 `packages/core/src/services/prompt/service.ts`，相关文件已标注原作者版权与修改说明。

## 分发要求

依据 AGPL-3.0 第 5、6、13 条，分发本衍生作品（含安装包或网络服务）时须：
- 保留上述版权、来源与许可声明；
- 随分发提供完整对应源码，并以 AGPL-3.0 授权整个衍生作品；
- 若通过网络向用户提供交互，须提供获取对应源码的途径。
