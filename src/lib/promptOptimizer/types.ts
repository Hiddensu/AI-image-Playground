/**
 * Copyright (C) 2025 linshenkx
 *
 * Derived from prompt-optimizer (https://github.com/linshenkx/prompt-optimizer),
 * licensed under the GNU Affero General Public License v3.0 only.
 * Modified for integration into GPT Image Playground.
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/** 精简自 prompt-optimizer 的 TemplateMetadata / MessageTemplate / Template 定义 */
export interface TemplateMetadata {
  version: string
  lastModified: number
  author?: string
  description?: string
  templateType: string
  language?: 'zh' | 'en'
  [key: string]: unknown
}

export interface MessageTemplate {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  name?: string
}

export interface Template {
  id: string
  name: string
  content: string | MessageTemplate[]
  metadata: TemplateMetadata
  isBuiltin?: boolean
}

export interface OptimizerMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
}

export interface TemplateContext {
  originalPrompt?: string
  iterateInput?: string
  lastOptimizedPrompt?: string
  optimizationMode?: string
  contextMode?: string
  customVariables?: Record<string, string>
  conversationContext?: string
  toolsContext?: string
  renderPhase?: string
  hasInputImages?: boolean
  inputImageCount?: number
  inputImagesJson?: string
  [key: string]: unknown
}
