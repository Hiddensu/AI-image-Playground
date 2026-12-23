import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../store/settingsSchema'
import type { AppSettings } from '../../types'
import { apiFetch } from '../platform'
import { isPromptOptimizerConfigured, optimizePrompt } from './optimizePrompt'
import { TemplateProcessor } from './templateProcessor'
import { getOptimizationTemplate, IMAGE_OPTIMIZE_TEMPLATES } from './templates'

vi.mock('../platform', async (importOriginal) => ({
  ...await importOriginal<typeof import('../platform')>(),
  apiFetch: vi.fn(),
}))

function makeSettings(): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    agentApiConfigMode: 'native',
    agentTextProfileId: 'text-profile',
    profiles: [
      {
        ...DEFAULT_SETTINGS.profiles[0],
        id: 'text-profile',
        provider: 'openai',
        apiMode: 'responses',
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-test',
        model: 'gpt-4o-mini',
        showInModelList: true,
      },
    ],
  }
}

describe('prompt optimizer (derived from prompt-optimizer AGPL templates)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('includes all 10 upstream text2image templates and resolves language default', () => {
    expect(IMAGE_OPTIMIZE_TEMPLATES).toHaveLength(10)
    expect(getOptimizationTemplate(undefined, 'zh-CN').id).toBe('image-general-optimize')
    expect(getOptimizationTemplate(undefined, 'en-US').id).toBe('image-general-optimize-en')
    expect(getOptimizationTemplate('image-photography-optimize').id).toBe('image-photography-optimize')
  })

  it('renders Mustache templates without HTML escaping and preserves placeholders', () => {
    const template = getOptimizationTemplate('image-general-optimize')
    const messages = TemplateProcessor.processTemplate(template, {
      originalPrompt: '一只{{颜色}}猫，4:5 竖版，不要模糊 & 变形',
      renderPhase: 'optimize',
      hasInputImages: false,
    })
    expect(messages).toHaveLength(2)
    expect(messages[0].role).toBe('system')
    expect(messages[1].role).toBe('user')
    expect(messages[1].content).toContain('"一只{{颜色}}猫，4:5 竖版，不要模糊 & 变形"')
    expect(messages[1].content).not.toContain('&amp;')
  })

  it('gates button visibility on Agent text API configuration', () => {
    expect(isPromptOptimizerConfigured(makeSettings())).toBe(true)
    expect(isPromptOptimizerConfigured({ ...makeSettings(), agentApiConfigMode: 'off' })).toBe(false)
    const noTextModel = makeSettings()
    noTextModel.profiles[0] = { ...noTextModel.profiles[0], apiMode: 'images' }
    expect(isPromptOptimizerConfigured(noTextModel)).toBe(false)
    const noKey = makeSettings()
    noKey.profiles[0] = { ...noKey.profiles[0], apiKey: '' }
    expect(isPromptOptimizerConfigured(noKey)).toBe(false)
  })

  it('calls Responses API with rendered template and returns optimized prompt', async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response(JSON.stringify({
      output: [{ type: 'message', content: [{ type: 'output_text', text: '柔和晨光下的一只{{颜色}}猫，4:5 竖版构图，不要模糊。' }] }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))

    const settings = makeSettings()
    const result = await optimizePrompt({
      targetPrompt: '一只{{颜色}}猫，4:5 竖版，不要模糊',
      settings,
      profile: settings.profiles[0],
    })

    expect(result).toContain('{{颜色}}猫')
    expect(apiFetch).toHaveBeenCalledTimes(1)
    const [url, init] = vi.mocked(apiFetch).mock.calls[0]
    expect(String(url)).toContain('https://api.example.com/v1')
    const body = JSON.parse(String(init?.body))
    expect(body.model).toBe('gpt-4o-mini')
    expect(body.instructions).toContain('图像提示词优化专家')
    expect(JSON.stringify(body.input)).toContain('一只{{颜色}}猫，4:5 竖版，不要模糊')
  })

  it('rejects empty LLM response', async () => {
    vi.mocked(apiFetch).mockResolvedValue(new Response(JSON.stringify({ output: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }))
    const settings = makeSettings()
    await expect(optimizePrompt({
      targetPrompt: '一只猫',
      settings,
      profile: settings.profiles[0],
    })).rejects.toThrow()
  })
})
