import { describe, expect, it } from 'vitest'
import { DEFAULT_PARAMS } from '../../types'
import { normalizeBoard } from './boardRepo'

describe('normalizeBoard', () => {
  it('drops entries without id and fills defaults', () => {
    expect(normalizeBoard(null)).toBeNull()
    expect(normalizeBoard('bad')).toBeNull()
    expect(normalizeBoard({ name: '缺少 id' })).toBeNull()
  })

  it('clamps concurrency and keeps valid lanes', () => {
    const board = normalizeBoard({
      id: 'board-a',
      name: '  ',
      concurrency: 99,
      defaults: { profileId: 'profile-a', model: 'gpt-image-1' },
      lanes: [
        { id: 'lane-a', name: '第一行', inputImageIds: ['img-a', '', 3], prompt: 'p', currentTaskId: 'task-a', historyTaskIds: ['task-b', 1] },
        { name: '没有 id' },
        null,
      ],
    })
    expect(board).not.toBeNull()
    expect(board?.name).toBe('Board')
    expect(board?.concurrency).toBe(8)
    expect(board?.defaults).toEqual({ profileId: 'profile-a', model: 'gpt-image-1' })
    expect(board?.lanes).toHaveLength(1)
    expect(board?.lanes[0]).toMatchObject({
      id: 'lane-a',
      name: '第一行',
      inputImageIds: ['img-a'],
      prompt: 'p',
      currentTaskId: 'task-a',
      historyTaskIds: ['task-b'],
    })

    expect(board?.params).toEqual({ ...DEFAULT_PARAMS, n: 1 })
    const withParams = normalizeBoard({ id: 'board-p', params: { quality: 'high', size: '1024x1024', n: 4, unknown: 'x' } })
    expect(withParams?.params.quality).toBe('high')
    expect(withParams?.params.size).toBe('1024x1024')
    expect(withParams?.params.n).toBe(1)
    expect((withParams?.params as unknown as Record<string, unknown>).unknown).toBeUndefined()
    expect(withParams?.params.output_format).toBe(DEFAULT_PARAMS.output_format)

    expect(normalizeBoard({ id: 'board-b', concurrency: 0 })?.concurrency).toBe(1)
    expect(normalizeBoard({ id: 'board-c', concurrency: 'fast' })?.concurrency).toBe(3)
    expect(normalizeBoard({ id: 'board-d' })?.lanes).toEqual([])
  })
})
