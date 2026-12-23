import { describe, expect, it } from 'vitest'
import { createSeedPrompts } from './seedPrompts'
import { PROMPT_CATEGORY_IDS } from './types'

describe('seed prompts', () => {
  const seeds = createSeedPrompts()

  it('内置 31 条电商图提示词，id 与标题唯一', () => {
    expect(seeds).toHaveLength(31)
    expect(new Set(seeds.map((item) => item.id)).size).toBe(seeds.length)
    expect(new Set(seeds.map((item) => item.title)).size).toBe(seeds.length)
  })

  it('覆盖全部 5 个分类，每条都有标签、内容和参考来源', () => {
    for (const category of PROMPT_CATEGORY_IDS) {
      expect(seeds.filter((item) => item.category === category).length).toBeGreaterThanOrEqual(5)
    }
    for (const item of seeds) {
      expect(item.content.length).toBeGreaterThan(40)
      expect(item.tags.length).toBeGreaterThan(0)
      expect(item.source?.trim()).toBeTruthy()
      expect(item.favorite).toBe(false)
      expect(item.usageCount).toBe(0)
    }
  })
})
