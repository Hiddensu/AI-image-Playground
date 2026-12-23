// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLanguage } from '../../lib/i18n'
import { SUB2API_PROVIDER } from '../../providers/customProviderSchema'
import { DEFAULT_RESPONSES_MODEL, createDefaultOpenAIProfile } from '../../providers/profileConfig'
import { normalizeSettings } from '../../store/settingsSchema'
import type { AppSettings } from '../../types'
import AgentSettingsTab from './AgentSettingsTab'

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('AgentSettingsTab', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  })

  it('混合模式允许 Google / New API 的 Gemini 3+ 文本配置，并区分原生与混合文案及网络搜索说明', () => {
    const googleText = createDefaultOpenAIProfile({
      id: 'google-text',
      name: 'Google 文本',
      provider: 'google',
      apiKey: 'AIza-key',
      model: 'gemini-nano-banana-2.1, gemini-3-pro',
    })
    const newApiText = createDefaultOpenAIProfile({
      id: 'newapi-gemini',
      name: 'New API Gemini',
      provider: 'new-api',
      baseUrl: 'https://newapi.example.com',
      apiKey: 'sk-key',
      apiMode: 'images',
      model: 'gemini-3.1-flash-image, gemini-3.1-pro',
    })
    const falImage = createDefaultOpenAIProfile({
      id: 'fal-image',
      name: 'fal 图像',
      provider: 'fal',
      apiKey: 'fal-key',
      model: 'google/nano-banana-2.1, xai/grok-imagine-image',
      selectedModel: 'google/nano-banana-2.1',
    })

    const hybridDraft = {
      ...normalizeSettings({
        profiles: [googleText, newApiText, falImage],
        activeProfileId: falImage.id,
        agentApiConfigMode: 'hybrid',
        agentImageProfileId: falImage.id,
      }),
      agentTextProfileId: googleText.id,
    }
    const hybridHtml = renderToStaticMarkup(<AgentSettingsTab draft={hybridDraft} commitSettings={vi.fn()} />)
    expect(hybridHtml).toContain('切换为「混合」模式，由文本模型驱动任意图像模型')
    expect(hybridHtml).toContain('支持 Responses API、Google 或 New API 的文本模型配置')
    expect(hybridHtml).toContain('允许 Agent 搜索互联网或读取网页内容（需所用模型和接口支持）')
    expect(hybridHtml).toContain('Google 文本 · Google · gemini-3-pro')
    expect(hybridHtml).toContain('fal 图像 · fal.ai · google/nano-banana-2.1')

    // 打开下拉框验证 New API 的 Gemini 3+ 文本配置也出现在选项中
    act(() => {
      root.render(<AgentSettingsTab draft={hybridDraft} commitSettings={vi.fn()} />)
    })
    const textSelectTrigger = container.querySelectorAll<HTMLElement>('.cursor-pointer')[1]
    act(() => textSelectTrigger.click())
    expect(container.textContent).toContain('New API Gemini · New API · gemini-3.1-pro')

    const nativeDraft = normalizeSettings({
      profiles: [googleText, newApiText, falImage],
      activeProfileId: falImage.id,
      agentApiConfigMode: 'native',
    })
    const nativeHtml = renderToStaticMarkup(<AgentSettingsTab draft={nativeDraft} commitSettings={vi.fn()} />)
    expect(nativeHtml).toContain('仅支持 Responses API 配置')
    expect(nativeHtml).toContain('没有可用配置')
  })

  it('从关闭切换到混合模式时自动选中可用的 Gemini 文本配置', () => {
    const googleText = createDefaultOpenAIProfile({
      id: 'google-text',
      name: 'Google 文本',
      provider: 'google',
      apiKey: 'AIza-key',
      model: 'gemini-3-pro',
    })
    const commitSettings = vi.fn()
    const draft = normalizeSettings({
      profiles: [googleText],
      activeProfileId: googleText.id,
      agentApiConfigMode: 'off',
    })
    act(() => {
      root.render(<AgentSettingsTab draft={draft} commitSettings={commitSettings} />)
    })
    const trigger = container.querySelector<HTMLElement>('.cursor-pointer')!
    act(() => trigger.click())
    const hybridOption = Array.from(container.querySelectorAll('span')).find((el) => el.textContent === '混合')!
    act(() => hybridOption.click())
    expect(commitSettings).toHaveBeenCalledWith(expect.objectContaining({
      agentApiConfigMode: 'hybrid',
      agentTextProfileId: 'google-text',
      agentImageProfileId: 'google-text',
    }))
  })

  it('localizes built-in providers while displaying profile and custom provider names verbatim', () => {
    const bytedance = createDefaultOpenAIProfile({
      id: 'seedream', name: '我的图像配置', provider: 'bytedance', apiKey: 'test-key', model: 'doubao-seedream-5-5-261028',
    })
    const custom = { ...SUB2API_PROVIDER, id: 'custom-seedream', name: '字节跳动' }
    const customImage = { ...bytedance, id: 'custom-image', provider: custom.id }
    const draft = normalizeSettings({
      profiles: [bytedance, customImage], customProviders: [custom], activeProfileId: bytedance.id,
      agentApiConfigMode: 'hybrid', agentImageProfileId: bytedance.id,
    })
    try {
      setLanguage('en')
      act(() => root.render(<AgentSettingsTab draft={draft} commitSettings={vi.fn()} />))
      const imageSelect = Array.from(container.querySelectorAll<HTMLElement>('.cursor-pointer'))
        .find((element) => element.textContent?.startsWith('我的图像配置 · ByteDance · '))
      expect(imageSelect).toBeDefined()
      act(() => imageSelect!.click())
      expect(container.querySelector('[data-option-value="custom-image"]')?.textContent).toContain('我的图像配置 · 字节跳动 · ')
    } finally {
      setLanguage('zh-CN')
    }
  })

  it('从混合切回原生模式时：无 Responses 配置清空为 null，有 Responses 配置时自动切换到 Responses 配置并排除纯 Gemini 文本配置', () => {
    const googleText = createDefaultOpenAIProfile({
      id: 'google-text',
      name: 'Google 文本',
      provider: 'google',
      apiKey: 'AIza-key',
      model: 'gemini-3-pro',
    })
    const newApiGeminiOnly = createDefaultOpenAIProfile({
      id: 'newapi-gemini-resp',
      name: 'New API Gemini',
      provider: 'new-api',
      baseUrl: 'https://newapi.example.com',
      apiKey: 'sk-key',
      apiMode: 'responses',
      model: 'gemini-3-pro, gemini-nano-banana-3',
    })
    const openaiResp = createDefaultOpenAIProfile({
      id: 'openai-resp',
      name: 'OpenAI Responses',
      provider: 'openai',
      apiKey: 'sk-openai',
      apiMode: 'responses',
      model: 'gpt-6.2-sol',
    })

    // 场景 1：没有可用 Responses 配置（只有 Google + New API 纯 Gemini 文本）-> 切到 native 应将 agentTextProfileId 置为 null
    const commitEmpty = vi.fn()
    const draftWithoutResp = {
      ...normalizeSettings({
        profiles: [googleText, newApiGeminiOnly],
        activeProfileId: googleText.id,
        agentApiConfigMode: 'hybrid',
      }),
      agentTextProfileId: googleText.id,
    }
    act(() => { root.render(<AgentSettingsTab draft={draftWithoutResp} commitSettings={commitEmpty} />) })
    act(() => { container.querySelector<HTMLElement>('.cursor-pointer')!.click() })
    act(() => { Array.from(container.querySelectorAll('span')).find((el) => el.textContent === '原生')!.click() })
    expect(commitEmpty).toHaveBeenCalledWith(expect.objectContaining({
      agentApiConfigMode: 'native',
      agentTextProfileId: null,
    }))

    // 场景 1.5：同配置混放文本与图像模型，以及包含旧模型时，文本与图像下拉分别显示实际会选用的受支持模型
    const mixedGoogle = createDefaultOpenAIProfile({
      id: 'mixed-google',
      name: 'Google 混合',
      provider: 'google',
      apiKey: 'AIza-key',
      model: 'gemini-2.5-pro, gemini-4-hydrogen, gemini-nano-banana-3',
      selectedModel: 'gemini-4-hydrogen',
    })
    const draftMixed = normalizeSettings({
      profiles: [mixedGoogle],
      activeProfileId: mixedGoogle.id,
      agentApiConfigMode: 'hybrid',
      agentTextProfileId: mixedGoogle.id,
      agentImageProfileId: mixedGoogle.id,
    })
    act(() => { root.render(<AgentSettingsTab draft={draftMixed} commitSettings={vi.fn()} />) })
    expect(container.textContent).toContain('Google 混合 · Google · gemini-4-hydrogen')
    expect(container.textContent).toContain('Google 混合 · Google · gemini-nano-banana-3')

    // 场景 2：存在 Responses 配置 -> 切到 native 自动选中 openai-resp
    const commitWithResp = vi.fn()
    const draftWithResp = {
      ...normalizeSettings({
        profiles: [googleText, newApiGeminiOnly, openaiResp],
        activeProfileId: googleText.id,
        agentApiConfigMode: 'hybrid',
      }),
      agentTextProfileId: googleText.id,
    }
    act(() => { root.render(<AgentSettingsTab draft={draftWithResp} commitSettings={commitWithResp} />) })
    act(() => { container.querySelector<HTMLElement>('.cursor-pointer')!.click() })
    act(() => { Array.from(container.querySelectorAll('span')).find((el) => el.textContent === '原生')!.click() })
    expect(commitWithResp).toHaveBeenCalledWith(expect.objectContaining({
      agentApiConfigMode: 'native',
      agentTextProfileId: 'openai-resp',
    }))
  })

  it('无可用文本配置时直接展示表单并带入当前生图配置的地址与 Key，保存后新增 Responses 文本配置', () => {
    const imageProfile = createDefaultOpenAIProfile({
      id: 'linyi', name: 'linyi', provider: 'openai', apiMode: 'images',
      baseUrl: 'https://api.linyiai.one', apiKey: 'sk-linyi', model: 'gpt-image-2.6-sunburst',
    })
    const commitSettings = vi.fn()
    const draft = normalizeSettings({
      profiles: [imageProfile], activeProfileId: imageProfile.id, agentApiConfigMode: 'native',
    })
    act(() => { root.render(<AgentSettingsTab draft={draft} commitSettings={commitSettings} />) })
    expect(container.textContent).toContain('没有可用配置')
    const inputs = container.querySelectorAll<HTMLInputElement>('input')
    expect(inputs[0].value).toBe('https://api.linyiai.one')
    expect(inputs[1].value).toBe('sk-linyi')
    expect(inputs[2].value).toBe(DEFAULT_RESPONSES_MODEL)

    act(() => { container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click() })
    expect(commitSettings).toHaveBeenCalledTimes(1)
    const next = commitSettings.mock.calls[0][0] as AppSettings
    expect(next.agentApiConfigMode).toBe('native')
    expect(next.profiles).toHaveLength(2)
    expect(next.profiles[0]).toEqual(imageProfile)
    const added = next.profiles.find((profile) => profile.id === next.agentTextProfileId)!
    expect(added).toMatchObject({
      provider: 'openai', apiMode: 'responses',
      baseUrl: 'https://api.linyiai.one', apiKey: 'sk-linyi', model: DEFAULT_RESPONSES_MODEL,
    })
  })

  it('可以编辑已选文本模型 API 的地址、Key 和模型', () => {
    const textProfile = createDefaultOpenAIProfile({
      id: 'text', name: '文本模型 API', provider: 'openai', apiMode: 'responses',
      baseUrl: 'https://old.example.com/v1', apiKey: 'sk-old', model: 'gpt-6.2-sol',
    })
    const commitSettings = vi.fn()
    const draft = normalizeSettings({
      profiles: [textProfile], activeProfileId: textProfile.id,
      agentApiConfigMode: 'native', agentTextProfileId: textProfile.id,
    })
    act(() => { root.render(<AgentSettingsTab draft={draft} commitSettings={commitSettings} />) })
    const editButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === '编辑')!
    act(() => { editButton.click() })
    const inputs = container.querySelectorAll<HTMLInputElement>('input')
    setInputValue(inputs[0], 'https://new.example.com/v1')
    setInputValue(inputs[1], 'sk-new')
    setInputValue(inputs[2], 'gpt-5.4')
    act(() => { container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click() })
    expect(commitSettings).toHaveBeenCalledTimes(1)
    const next = commitSettings.mock.calls[0][0] as AppSettings
    expect(next.profiles[0]).toMatchObject({
      baseUrl: 'https://new.example.com/v1', apiKey: 'sk-new', model: 'gpt-5.4',
    })
  })
})
