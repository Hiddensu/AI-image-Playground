import { describe, expect, it } from 'vitest'
import { buildReferenceImageLegend, prependReferenceImageLegend } from './referenceImageLegend'

describe('buildReferenceImageLegend', () => {
  it('returns an empty string when there is no reference image', () => {
    expect(buildReferenceImageLegend(0)).toBe('')
    expect(buildReferenceImageLegend(-1, 'en')).toBe('')
  })

  it('numbers a single reference image as Image 1', () => {
    expect(buildReferenceImageLegend(1)).toBe([
      '【参考图编号】本次附上 1 张参考图：',
      '图1 = [image 1]',
      '提示词中的“图1”即指这张参考图。',
    ].join('\n'))
    expect(buildReferenceImageLegend(1, 'en')).toBe([
      '[Reference image numbering] 1 reference image is attached:',
      'Image 1 = [image 1]',
      '"Image 1" in the prompt refers to this image.',
    ].join('\n'))
  })

  it('lists every reference image in upload order', () => {
    expect(buildReferenceImageLegend(3)).toBe([
      '【参考图编号】本次按上传顺序附上 3 张参考图：',
      '图1 = [image 1]',
      '图2 = [image 2]',
      '图3 = [image 3]',
      '提示词中的“图1”至“图3”分别指对应编号的参考图。',
    ].join('\n'))
    expect(buildReferenceImageLegend(3, 'en')).toBe([
      '[Reference image numbering] 3 reference images are attached in upload order:',
      'Image 1 = [image 1]',
      'Image 2 = [image 2]',
      'Image 3 = [image 3]',
      '"Image 1" to "Image 3" in the prompt refer to the correspondingly numbered image.',
    ].join('\n'))
  })
})

describe('prependReferenceImageLegend', () => {
  it('keeps the prompt untouched without reference images', () => {
    expect(prependReferenceImageLegend('把背景换成海边', 0)).toBe('把背景换成海边')
  })

  it('puts the legend before the user prompt separated by a blank line', () => {
    expect(prependReferenceImageLegend('把图1的帽子给图2戴上', 2, 'zh-CN')).toBe(
      `${buildReferenceImageLegend(2, 'zh-CN')}\n\n把图1的帽子给图2戴上`,
    )
  })
})
