// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PARAMS, type AgentConversation, type DetailTaskSource, type TaskRecord } from '../types'
import { createPrivacyModeState } from '../lib/privacyMode'
import { useStore } from '../store'
import { DEFAULT_SETTINGS } from '../store/settingsSchema'
import { useTaskNavigation, type UseTaskNavigationOptions } from './useTaskNavigation'

function makeTask(overrides: Partial<TaskRecord> & { id: string }): TaskRecord {
  return {
    prompt: overrides.id,
    params: { ...DEFAULT_PARAMS },
    inputImageIds: [],
    outputImages: ['img-' + overrides.id],
    status: 'done',
    error: null,
    createdAt: 1,
    finishedAt: 2,
    elapsed: 1,
    ...overrides,
  }
}

function makeConversation(overrides: Partial<AgentConversation> & { id: string }): AgentConversation {
  return {
    title: '对话',
    createdAt: 1,
    updatedAt: 1,
    rounds: [],
    messages: [],
    ...overrides,
  }
}

describe('useTaskNavigation', () => {
  let root: ReturnType<typeof createRoot>
  let previousState: ReturnType<typeof useStore.getState>
  let latest: ReturnType<typeof useTaskNavigation>

  function Harness(props: UseTaskNavigationOptions) {
    latest = useTaskNavigation(props)
    return null
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    previousState = useStore.getState()
    document.body.innerHTML = '<div id="root"></div>'
    root = createRoot(document.getElementById('root')!)
    useStore.setState({
      settings: { ...DEFAULT_SETTINGS, showTaskNavigationBar: true },
      tasks: [],
      agentConversations: [],
      privacyMode: null,
      searchQuery: '',
      filterStatus: 'all',
      filterFavorite: false,
      activeFavoriteCollectionId: null,
      detailTaskId: null,
      detailTaskSource: null,
      detailTaskImageIndex: 0,
    })
  })

  afterEach(() => {
    act(() => root.unmount())
    document.body.replaceChildren()
    useStore.setState(previousState, true)
    vi.unstubAllGlobals()
  })

  function renderNav(props: UseTaskNavigationOptions) {
    act(() => {
      root.render(<Harness {...props} />)
    })
  }



  it('restricts agent-round navigation to visible deduplicated tasks within the same round', () => {
    const r1a = makeTask({ id: 'r1a', createdAt: 10 })
    const r1b = makeTask({ id: 'r1b', createdAt: 20 })
    const r1Hidden = makeTask({ id: 'r1-hidden', createdAt: 30 })
    const r2a = makeTask({ id: 'r2a', createdAt: 40 })

    const conv = makeConversation({
      id: 'conv-1',
      createdAt: 10,
      rounds: [
        {
          id: 'round-1',
          index: 1,
          userMessageId: 'u1',
          prompt: 'first',
          inputImageIds: [],
          outputTaskIds: ['r1a', 'missing-task', 'r1b', 'r1a', 'r1-hidden'],
          status: 'done',
          error: null,
          createdAt: 1,
          finishedAt: 2,
        },
        {
          id: 'round-2',
          index: 2,
          userMessageId: 'u2',
          prompt: 'second',
          inputImageIds: [],
          outputTaskIds: ['r2a'],
          status: 'done',
          error: null,
          createdAt: 3,
          finishedAt: 4,
        },
      ],
    })

    const privacyMode = createPrivacyModeState({
      ...useStore.getState(),
      tasks: [r1Hidden],
      agentConversations: [],
    }, 5)

    useStore.setState({
      tasks: [r1a, r1b, r1Hidden, r2a],
      agentConversations: [conv],
      privacyMode,
      detailTaskId: 'r1a',
      detailTaskSource: { type: 'agent-round', conversationId: 'conv-1', roundId: 'round-1' },
    })

    renderNav({ active: true, currentTaskId: 'r1a' })
    expect(latest.enabled).toBe(true)
    expect(latest.tasks.map((t) => t.id)).toEqual(['r1a', 'r1b'])
    expect(latest.currentIndex).toBe(0)

    // 隐藏整个会话时禁用
    useStore.setState((s) => ({
      privacyMode: s.privacyMode
        ? { ...s.privacyMode, hiddenConversationIds: new Set(['conv-1']) }
        : null,
    }))
    renderNav({ active: true, currentTaskId: 'r1a' })
    expect(latest.enabled).toBe(false)
    expect(latest.tasks).toEqual([])
  })

  it('disables navigation when setting is off or detailTaskSource is null', () => {
    const t1 = makeTask({ id: 't1', createdAt: 1 })
    const t2 = makeTask({ id: 't2', createdAt: 2 })
    useStore.setState({
      tasks: [t1, t2],
      detailTaskId: 't2',
      detailTaskSource: { type: 'gallery' },
      settings: { ...DEFAULT_SETTINGS, showTaskNavigationBar: false },
    })

    renderNav({ active: true, currentTaskId: 't2' })
    expect(latest.enabled).toBe(false)
    expect(latest.tasks).toEqual([])

    useStore.setState({
      settings: { ...DEFAULT_SETTINGS, showTaskNavigationBar: true },
      detailTaskSource: null,
    })
    renderNav({ active: true, currentTaskId: 't2' })
    expect(latest.enabled).toBe(false)
    expect(latest.tasks).toEqual([])
  })
})
