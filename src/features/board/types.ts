/** 流水线工作台：一块板包含若干有序的行，每行是「输入图 + 提示词」，生成记录复用 TaskRecord */
import type { TaskParams } from '../../types'

export interface BoardLane {
  id: string
  name: string
  /** 输入参考图，image store id 列表 */
  inputImageIds: string[]
  /** null 或空白表示沿用 board.defaultPrompt */
  prompt: string | null
  /** 最近一次生成对应的任务；任务状态就是行的状态 */
  currentTaskId?: string
  /** 重新生成前的历史任务，保留最近若干条便于回溯 */
  historyTaskIds?: string[]
  updatedAt: number
}

export interface BoardDefaults {
  /** 为空时使用设置中当前启用的 API 配置 */
  profileId: string | null
  model: string | null
}

/** 灯箱预览目标：本地图片库中的图片，或尚未下载到本地的远程原图链接 */
export interface BoardPreviewTarget {
  imageId?: string
  url?: string
}

export interface Board {
  id: string
  name: string
  defaultPrompt: string
  defaults: BoardDefaults
  /** 板级生图参数（尺寸、质量等），对所有行生效；n 固定为 1，每行只生成一张 */
  params: TaskParams
  concurrency: number
  lanes: BoardLane[]
  createdAt: number
  updatedAt: number
}
