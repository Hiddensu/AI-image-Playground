import { useMemo, useState } from 'react'
import type { TaskRecord } from '../types'
import { useStore, removeTask } from '../store'
import { editTaskOutputsInBoard, reuseTaskInBoard } from '../features/board/boardHistoryActions'
import { useVisibleTasks } from '../hooks/usePrivacyMode'
import { getGeneratedImageCount } from '../lib/taskState'
import { getTaskPromptText } from '../lib/promptImageMentions'
import { t, useLanguage } from '../lib/i18n'
import { ChevronLeftIcon, CloseIcon, FavoriteIcon, HistoryIcon, ImageIcon, SearchIcon } from './icons'
import TaskCard from './TaskCard'

type TaskSource = 'legacy' | 'board' | 'agent'
type SourceFilter = 'all' | TaskSource
type StatusFilter = 'all' | 'done' | 'error' | 'running'
type SortOrder = 'newest' | 'oldest'

const SECONDARY_BTN = 'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-[12.5px] font-medium text-fg shadow-[0_1px_1px_rgb(0_0_0/0.04)] transition-colors hover:bg-fill disabled:cursor-not-allowed disabled:opacity-50'

function getTaskSource(task: TaskRecord): TaskSource {
  if (task.boardId || task.laneId) return 'board'
  if (task.sourceMode === 'agent' || task.agentConversationId || task.agentRoundId) return 'agent'
  return 'legacy'
}

function getTaskTime(task: TaskRecord) {
  return task.createdAt || task.finishedAt || 0
}

export default function HistoryWorkspace() {
  useLanguage()
  const allTasks = useVisibleTasks()
  const setAppMode = useStore((s) => s.setAppMode)
  const setDetailTaskId = useStore((s) => s.setDetailTaskId)
  const setConfirmDialog = useStore((s) => s.setConfirmDialog)

  const [query, setQuery] = useState('')
  const [source, setSource] = useState<SourceFilter>('all')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [favoriteOnly, setFavoriteOnly] = useState(false)
  const [sort, setSort] = useState<SortOrder>('newest')

  const stats = useMemo(() => {
    let images = 0
    let legacy = 0
    for (const task of allTasks) {
      if (task.status === 'done') images += getGeneratedImageCount(task)
      if (getTaskSource(task) === 'legacy') legacy++
    }
    return { total: allTasks.length, images, legacy }
  }, [allTasks])

  const filteredTasks = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    const list = allTasks.filter((task) => {
      if (source !== 'all' && getTaskSource(task) !== source) return false
      if (status !== 'all' && task.status !== status) return false
      if (favoriteOnly && !task.isFavorite) return false
      if (keyword) {
        const haystack = [
          getTaskPromptText(task.prompt, task.inputImageIds.length),
          task.apiModel,
          task.apiProfileName,
          task.apiProvider,
        ].filter(Boolean).join(' ').toLowerCase()
        if (!haystack.includes(keyword)) return false
      }
      return true
    })
    return list.sort((a, b) => sort === 'newest' ? getTaskTime(b) - getTaskTime(a) : getTaskTime(a) - getTaskTime(b))
  }, [allTasks, query, source, status, favoriteOnly, sort])

  const hasFilters = Boolean(query.trim() || source !== 'all' || status !== 'all' || favoriteOnly)

  const sourceOptions: Array<{ value: SourceFilter; label: string; count: number }> = [
    { value: 'all', label: t('history.sourceAll'), count: stats.total },
    { value: 'legacy', label: t('history.sourceLegacy'), count: stats.legacy },
    { value: 'board', label: t('history.sourceBoard'), count: allTasks.filter((task) => getTaskSource(task) === 'board').length },
    { value: 'agent', label: t('history.sourceAgent'), count: allTasks.filter((task) => getTaskSource(task) === 'agent').length },
  ]

  return (
    <main data-history-main data-no-drag-select className="safe-area-x mx-auto max-w-[1680px] pb-24">
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 px-1 pt-4 sm:pt-5">
        <button
          type="button"
          onClick={() => setAppMode('board')}
          className={SECONDARY_BTN}
        >
          <ChevronLeftIcon className="h-4 w-4" />
          {t('history.backToBoard')}
        </button>
        <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-fg">
          <HistoryIcon className="h-4 w-4 text-fg-secondary" />
          {t('history.title')}
          <span className="text-[13px] font-normal text-fg-muted">{t('history.stats', { count: stats.total, images: stats.images })}</span>
        </h2>
        <span className="hidden text-xs text-fg-faint xl:inline">{t('history.hint')}</span>
      </div>

      <div className="mb-4 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex h-8 items-center gap-1.5 rounded-[9px] border border-transparent bg-fill p-[3px]">
            {sourceOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setSource(option.value)}
                className={`rounded-[7px] px-2.5 py-1 text-[12.5px] transition-colors ${source === option.value ? 'raised text-fg font-medium' : 'text-fg-muted hover:text-fg'}`}
              >
                {option.label} <span className="tabular-nums text-[11px] opacity-70">{option.count}</span>
              </button>
            ))}
          </div>

          <div className="flex h-8 min-w-[200px] flex-1 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 focus-within:border-focus-line">
            <SearchIcon className="h-3.5 w-3.5 shrink-0 text-fg-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('history.searchPlaceholder')}
              aria-label={t('history.searchPlaceholder')}
              className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-faint"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label={t('common.clear')} className="rounded p-0.5 text-fg-faint hover:text-fg">
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <label className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs text-fg-muted">
            <span className="shrink-0">{t('history.status')}</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className="bg-transparent text-[13px] font-medium text-fg outline-none">
              <option value="all">{t('history.statusAll')}</option>
              <option value="done">{t('history.statusDone')}</option>
              <option value="error">{t('history.statusError')}</option>
              <option value="running">{t('history.statusRunning')}</option>
            </select>
          </label>

          <button
            type="button"
            onClick={() => setFavoriteOnly((value) => !value)}
            className={`${SECONDARY_BTN} ${favoriteOnly ? 'border-focus-line bg-tint-blue text-tone-blue' : ''}`}
          >
            <FavoriteIcon filled={favoriteOnly} className="h-3.5 w-3.5" />
            {t('history.favoriteOnly')}
          </button>

          <label className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs text-fg-muted">
            <span className="shrink-0">{t('history.sort')}</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortOrder)} className="bg-transparent text-[13px] font-medium text-fg outline-none">
              <option value="newest">{t('history.sortNewest')}</option>
              <option value="oldest">{t('history.sortOldest')}</option>
            </select>
          </label>
        </div>
      </div>

      {filteredTasks.length === 0 ? (
        <div className="rounded-xl border-[1.5px] border-dashed border-line bg-card/60 px-6 py-16 text-center">
          <ImageIcon className="mx-auto mb-3 h-10 w-10 text-fg-disabled" strokeWidth={1} />
          <b className="block text-sm text-fg">{hasFilters ? t('history.emptyFiltered') : t('history.empty')}</b>
          {hasFilters && (
            <button
              type="button"
              onClick={() => { setQuery(''); setSource('all'); setStatus('all'); setFavoriteOnly(false) }}
              className="mt-3 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-fg transition-colors hover:bg-fill"
            >
              {t('history.resetFilters')}
            </button>
          )}
        </div>
      ) : (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-label={t('history.title')}>
          {filteredTasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              onClick={() => setDetailTaskId(task.id, { type: 'gallery' })}
              onReuse={() => { void reuseTaskInBoard(task) }}
              onEditOutputs={() => { void editTaskOutputsInBoard(task) }}
              editOutputLabel={t('common.annotationEdit')}
              onDelete={() => setConfirmDialog({
                title: t('common.deleteTask'),
                message: t('common.deleteThisTaskImagesUsedOnlyBy'),
                tone: 'danger',
                action: () => { void removeTask(task) },
              })}
            />
          ))}
        </section>
      )}
    </main>
  )
}
