/**
 * Copyright (C) 2025 linshenkx
 *
 * Derived from packages/core/src/services/template/default-templates/index.ts in
 * prompt-optimizer (https://github.com/linshenkx/prompt-optimizer),
 * licensed under the GNU Affero General Public License v3.0 only.
 * Modified: only image-optimize/text2image built-in templates are included.
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { template as imageGeneralOptimize } from './general-image-optimize'
import { template as imageGeneralOptimizeEn } from './general-image-optimize_en'
import { template as imageChineseOptimize } from './chinese-model-optimize'
import { template as imageChineseOptimizeEn } from './chinese-model-optimize_en'
import { template as imagePhotographyOptimize } from './photography-optimize'
import { template as imagePhotographyOptimizeEn } from './photography-optimize_en'
import { template as imageCreativeText2Image } from './creative-text2image'
import { template as imageCreativeText2ImageEn } from './creative-text2image_en'
import { template as imageJsonStructuredOptimize } from './json-structured-optimize'
import { template as imageJsonStructuredOptimizeEn } from './json-structured-optimize_en'
import type { Template } from '../types'

/** 上游 image-optimize/text2image 全套 10 个内置模板（5 种优化风格 × 中英） */
export const IMAGE_OPTIMIZE_TEMPLATES: Template[] = [
  imageGeneralOptimize,
  imageGeneralOptimizeEn,
  imageChineseOptimize,
  imageChineseOptimizeEn,
  imagePhotographyOptimize,
  imagePhotographyOptimizeEn,
  imageCreativeText2Image,
  imageCreativeText2ImageEn,
  imageJsonStructuredOptimize,
  imageJsonStructuredOptimizeEn,
]

const TEMPLATE_MAP = new Map(IMAGE_OPTIMIZE_TEMPLATES.map((item) => [item.id, item]))

/** 对应上游 PromptService.getDefaultTemplateId 的 text2imageOptimize 回退链 */
export function getOptimizationTemplate(templateId?: string, language = 'zh-CN'): Template {
  if (templateId) {
    const found = TEMPLATE_MAP.get(templateId)
    if (found) return found
  }
  const preferred = language.toLowerCase().startsWith('zh')
    ? 'image-general-optimize'
    : 'image-general-optimize-en'
  return TEMPLATE_MAP.get(preferred) ?? IMAGE_OPTIMIZE_TEMPLATES[0]
}
