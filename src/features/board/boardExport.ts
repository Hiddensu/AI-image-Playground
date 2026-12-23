import { strToU8, zipSync } from 'fflate'
import type { TaskRecord } from '../../types'
import { getImageExtension } from '../../lib/dataUrl'
import { ensureImageCached } from '../../lib/imageCache'
import { sanitizeFileNamePart } from '../../lib/exportFileName'
import { apiFetch } from '../../lib/platform'
import { saveFile } from '../../lib/saveFile'
import { AGENT_STOPPED_MESSAGE } from '../../lib/taskState'
import { boardLaneEffectivePrompt } from './boardStore'
import type { Board } from './types'

export interface BoardExportResult {
  successCount: number
  failCount: number
  canceled?: boolean
  location?: string
}

function dataUrlBytes(dataUrl: string): Uint8Array | null {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) return null
  const meta = dataUrl.slice(0, comma)
  const body = dataUrl.slice(comma + 1)
  try {
    const binary = meta.includes(';base64') ? atob(body) : decodeURIComponent(body)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

function dataUrlExtension(dataUrl: string) {
  const match = /^data:([^;,]+)/.exec(dataUrl)
  const ext = match ? getImageExtension(match[1]) : undefined
  return ext === 'jpeg' ? 'jpg' : ext || 'png'
}

export function escapeCsvCell(value: string) {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

function laneStatusLabel(task: TaskRecord | undefined) {
  if (!task) return '待生成'
  if (task.status === 'done') return '已完成'
  if (task.status === 'running') return '生成中'
  return task.error === AGENT_STOPPED_MESSAGE ? '已停止' : '失败'
}

/** 导出已完成的结果与 manifest.csv（行号、名称、提示词、模型、状态、输出文件、耗时、任务 ID） */
export async function exportBoardZip(board: Board, tasks: TaskRecord[]): Promise<BoardExportResult> {
  const now = new Date()
  const files: Record<string, [Uint8Array, { mtime: Date }]> = {}
  const rows: string[][] = [['行号', '名称', '提示词', '模型', '状态', '输出文件', '耗时(秒)', '任务ID']]
  let successCount = 0
  let failCount = 0

  for (const [index, lane] of board.lanes.entries()) {
    const task = lane.currentTaskId ? tasks.find((item) => item.id === lane.currentTaskId) : undefined
    const order = String(index + 1).padStart(2, '0')
    const base = sanitizeFileNamePart(lane.name) || `lane-${order}`
    const outputNames: string[] = []

    const localIds = task?.status === 'done' ? task.outputImages : []
    const remotes = task?.status === 'done' ? (task.remoteOutputs ?? []) : []
    const total = localIds.length + remotes.length
    if (total > 0) {
      for (const [k, imageId] of localIds.entries()) {
        try {
          const dataUrl = await ensureImageCached(imageId)
          if (!dataUrl) throw new Error('图片已不存在')
          const bytes = dataUrlBytes(dataUrl)
          if (!bytes) throw new Error('无法解析图片数据')
          const suffix = total > 1 ? `_${k + 1}` : ''
          const fileName = `${order}_${base}${suffix}.${dataUrlExtension(dataUrl)}`
          files[fileName] = [bytes, { mtime: now }]
          outputNames.push(fileName)
          successCount++
        } catch (err) {
          console.warn('导出流水线图片失败', imageId, err)
          failCount++
        }
      }
      // 已生成但未下载到本地的远程结果：导出时再尝试拉取一次（客户端中经 Rust 拉取不受跨域限制）
      for (const [k, remote] of remotes.entries()) {
        try {
          const response = await apiFetch(remote.url, { cache: 'no-store' })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const blob = await response.blob()
          if (!blob.size) throw new Error('图片链接返回了空内容。')
          const ext = getImageExtension(blob.type)
          const suffix = total > 1 ? `_${localIds.length + k + 1}` : ''
          const fileName = `${order}_${base}${suffix}.${ext === 'jpeg' ? 'jpg' : ext || 'png'}`
          files[fileName] = [new Uint8Array(await blob.arrayBuffer()), { mtime: now }]
          outputNames.push(fileName)
          successCount++
        } catch (err) {
          console.warn('导出远程结果失败', remote.url, err)
          failCount++
        }
      }
    }

    rows.push([
      order,
      lane.name,
      boardLaneEffectivePrompt(board, lane),
      task?.apiModel ?? board.defaults.model ?? '',
      laneStatusLabel(task),
      outputNames.join(' '),
      task?.elapsed != null ? (task.elapsed / 1000).toFixed(1) : '',
      task?.id ?? '',
    ])
  }

  files['manifest.csv'] = [strToU8(`\uFEFF${rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')}`), { mtime: now }]
  const zipped = zipSync(files, { level: 6 })
  const zipName = `${sanitizeFileNamePart(board.name) || 'board'}.zip`
  const saved = await saveFile(zipped, zipName)
  if (saved === null) return { successCount: 0, failCount: 0, canceled: true }
  return { successCount, failCount, location: saved }
}
