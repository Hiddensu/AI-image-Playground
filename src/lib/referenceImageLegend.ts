import type { Language } from '../types'

/**
 * 参考图顺序说明：把每张参考图按上传顺序编号后写进提示词开头，
 * 模型才能把提示词里的“图1 / 图2”与接口收到的第 1 / 2 张图对上号。
 */
export function buildReferenceImageLegend(count: number, language: Language = 'zh-CN'): string {
  if (count <= 0) return ''
  if (language === 'en') {
    const rows = Array.from({ length: count }, (_, i) => `Image ${i + 1} = [image ${i + 1}]`)
    if (count === 1) {
      return ['[Reference image numbering] 1 reference image is attached:', rows[0], '"Image 1" in the prompt refers to this image.'].join('\n')
    }
    return [
      `[Reference image numbering] ${count} reference images are attached in upload order:`,
      ...rows,
      `"Image 1" to "Image ${count}" in the prompt refer to the correspondingly numbered image.`,
    ].join('\n')
  }
  const rows = Array.from({ length: count }, (_, i) => `图${i + 1} = [image ${i + 1}]`)
  if (count === 1) {
    return ['【参考图编号】本次附上 1 张参考图：', rows[0], '提示词中的“图1”即指这张参考图。'].join('\n')
  }
  return [
    `【参考图编号】本次按上传顺序附上 ${count} 张参考图：`,
    ...rows,
    `提示词中的“图1”至“图${count}”分别指对应编号的参考图。`,
  ].join('\n')
}

/** 在提示词前拼接参考图编号说明；没有参考图时原样返回 */
export function prependReferenceImageLegend(prompt: string, count: number, language: Language = 'zh-CN'): string {
  const legend = buildReferenceImageLegend(count, language)
  if (!legend) return prompt
  return `${legend}\n\n${prompt}`
}
