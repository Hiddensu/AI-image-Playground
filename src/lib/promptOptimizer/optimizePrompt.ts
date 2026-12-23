/**
 * Copyright (C) 2025 linshenkx
 *
 * Derived from packages/core/src/services/prompt/service.ts in
 * prompt-optimizer (https://github.com/linshenkx/prompt-optimizer),
 * licensed under the GNU Affero General Public License v3.0 only.
 * Modified: adapted to GPT Image Playground's Agent text API profile and
 * Responses API transport; kept validate / resolveMessages / validateResponse flow.
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { ApiProfile, AppSettings, ResponsesApiResponse } from '../../types'
import { getLanguage, t } from '../../i18n'
import { getAgentTextApiProfile } from '../../store/settingsSchema'
import { isAgentTextApiProfile } from '../../providers/profileConfig'
import { createTimedImageRequest, getApiErrorMessage, rethrowTimeoutOrAbortError } from '../../providers/imagePipeline'
import { normalizeResponsesPayload } from '../../providers/responsesShared'
import { buildProfileApiUrl, readClientDevProxyConfig, shouldUseApiProxy } from '../devProxy'
import { apiFetch } from '../platform'
import { TemplateProcessor } from './templateProcessor'
import { getOptimizationTemplate } from './templates'
import type { OptimizerMessage } from './types'

export interface OptimizePromptOptions {
  targetPrompt: string
  settings: AppSettings
  profile: ApiProfile
  templateId?: string
  signal?: AbortSignal
}

/** 复用 Agent 文本模型配置：mode 非 off 且文本 API 的 URL / Key / 模型齐全 */
export function isPromptOptimizerConfigured(settings: AppSettings): boolean {
  if (settings.agentApiConfigMode === 'off') return false
  const profile = getAgentTextApiProfile(settings)
  if (!profile) return false
  if (!profile.baseUrl.trim() || !profile.apiKey.trim() || !profile.model.trim()) return false
  return isAgentTextApiProfile(profile, settings.agentApiConfigMode)
}

/** 对应上游 PromptService.validateOptimizationRequest / validateResponse */
function validateOptimizationRequest(targetPrompt: string, profile: ApiProfile) {
  if (!targetPrompt?.trim()) throw new Error(t('promptOptimizer.emptyPrompt'))
  if (!profile.model?.trim()) throw new Error(t('promptOptimizer.modelRequired'))
}

function validateResponse(response: string) {
  if (!response?.trim()) throw new Error(t('promptOptimizer.emptyResponse'))
}

/** 对应上游 PromptService.resolveOptimizationMessages */
function resolveOptimizationMessages(targetPrompt: string, templateId?: string): OptimizerMessage[] {
  const template = getOptimizationTemplate(templateId, getLanguage())
  if (!template?.content) throw new Error(t('promptOptimizer.templateUnavailable'))
  const baseContext = {
    originalPrompt: targetPrompt,
    optimizationMode: 'optimize',
    renderPhase: 'optimize',
    hasInputImages: false,
    inputImageCount: 0,
    inputImagesJson: '[]',
  }
  return TemplateProcessor.processTemplate(template, TemplateProcessor.createExtendedContext(baseContext))
}

/** 同上游 PromptService.splitMultimodalMessages：合并 system 消息，其余转为 Responses input */
function splitMessages(messages: OptimizerMessage[]): { instructions?: string; input: unknown[] } {
  const instructions = messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content.trim())
    .filter(Boolean)
    .join('\n\n')
  const input = messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: [{ type: message.role === 'assistant' ? 'output_text' : 'input_text', text: message.content }],
    }))
  return { instructions: instructions || undefined, input }
}

function extractResponsesText(payload: ResponsesApiResponse): string {
  const chunks: string[] = []
  for (const item of payload.output ?? []) {
    if (item.type !== 'message') continue
    for (const part of item.content ?? []) {
      if ((part.type === 'output_text' || part.type === 'text') && typeof part.text === 'string') {
        chunks.push(part.text)
      } else if (part.type === 'refusal' && typeof part.refusal === 'string') {
        chunks.push(part.refusal)
      }
    }
  }
  return chunks.join('\n').trim()
}

/** 对应上游 PromptService.optimizePrompt：校验 → 模板渲染 → 文本模型调用 → 响应校验 */
export async function optimizePrompt(opts: OptimizePromptOptions): Promise<string> {
  const { targetPrompt, settings, profile, templateId, signal } = opts
  validateOptimizationRequest(targetPrompt, profile)

  const messages = resolveOptimizationMessages(targetPrompt, templateId)
  const { instructions, input } = splitMessages(messages)

  const proxyConfig = readClientDevProxyConfig()
  const useApiProxy = shouldUseApiProxy(profile.apiProxy, proxyConfig)
  const { controller, dispose } = createTimedImageRequest(profile.timeout, signal)

  try {
    const body: Record<string, unknown> = {
      model: profile.model,
      input,
    }
    if (instructions) body.instructions = instructions
    if (profile.reasoningEffort) body.reasoning = { effort: profile.reasoningEffort }

    const response = await apiFetch(buildProfileApiUrl(profile, 'responses', proxyConfig, useApiProxy), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${profile.apiKey}`,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
      body: JSON.stringify(body),
      signal: controller.signal,
    })

    if (!response.ok) {
      throw new Error(await getApiErrorMessage(response))
    }

    const payload = normalizeResponsesPayload(await response.json())
    if (!payload) throw new Error(t('promptOptimizer.invalidResponse'))
    const result = extractResponsesText(payload)
    validateResponse(result)
    return result
  } catch (err) {
    rethrowTimeoutOrAbortError(err, controller, signal)
  } finally {
    dispose()
  }
}
