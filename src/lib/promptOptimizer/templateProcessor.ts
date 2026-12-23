/**
 * Copyright (C) 2025 linshenkx
 *
 * Derived from packages/core/src/services/template/processor.ts in
 * prompt-optimizer (https://github.com/linshenkx/prompt-optimizer),
 * licensed under the GNU Affero General Public License v3.0 only.
 * Modified: trimmed unused conversation/tool helpers and adapted types.
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import Mustache from 'mustache'
import type { OptimizerMessage, Template, TemplateContext } from './types'

/**
 * 模板变量上下文
 */
export class TemplateValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TemplateValidationError'
  }
}

type MustacheLambdaRender = (template: string) => string

interface BuiltInTemplateHelpers {
  toJson: () => (text: string, render: MustacheLambdaRender) => string
}

/**
 * Simplified template processor with organized methods
 */
export class TemplateProcessor {
  /**
   * Prompt templates render plain text for LLMs rather than HTML.
   * Override escaping per-call so double-brace placeholders (built-in, custom,
   * and user conversation variables) never get corrupted into HTML entities
   * without mutating Mustache's global escape hook.
   */
  private static readonly PLAIN_TEXT_RENDER_OPTIONS = {
    escape: (value: unknown): string => String(value),
  }

  static processTemplate(template: Template, context: TemplateContext): OptimizerMessage[] {
    this.validateTemplate(template)
    return this.buildMessages(template, context)
  }

  private static validateTemplate(template: Template): void {
    if (!template?.content) {
      throw new TemplateValidationError(
        `Template content is missing or invalid for template: ${template?.id || 'unknown'}`,
      )
    }
    if (Array.isArray(template.content) && template.content.length === 0) {
      throw new TemplateValidationError(`Template content cannot be empty for template: ${template.id}`)
    }
  }

  private static buildMessages(template: Template, context: TemplateContext): OptimizerMessage[] {
    if (typeof template.content === 'string') {
      const messages: OptimizerMessage[] = [{ role: 'system', content: template.content }]
      if (context.originalPrompt) messages.push({ role: 'user', content: context.originalPrompt })
      return messages
    }

    if (Array.isArray(template.content)) {
      const renderContext = this.createRenderContext(context)
      return template.content.map((msg) => ({
        role: msg.role,
        content: Mustache.render(
          msg.content,
          renderContext,
          undefined,
          this.PLAIN_TEXT_RENDER_OPTIONS,
        ),
      }))
    }

    throw new TemplateValidationError(`Invalid template content format for template: ${template.id}`)
  }

  static isSimpleTemplate(template: Template): boolean {
    return typeof template.content === 'string'
  }

  static createExtendedContext(baseContext: TemplateContext, customVariables?: Record<string, string>): TemplateContext {
    const extendedContext: TemplateContext = { ...baseContext, customVariables }
    if (customVariables) {
      Object.entries(customVariables).forEach(([key, value]) => {
        if (extendedContext[key] === undefined) extendedContext[key] = value
      })
    }
    return extendedContext
  }

  private static createRenderContext(context: TemplateContext): TemplateContext & { helpers: BuiltInTemplateHelpers } {
    return { ...context, helpers: this.createBuiltInHelpers() }
  }

  private static createBuiltInHelpers(): BuiltInTemplateHelpers {
    return {
      toJson: () => (text: string, render: MustacheLambdaRender) => JSON.stringify(render(text)),
    }
  }
}
