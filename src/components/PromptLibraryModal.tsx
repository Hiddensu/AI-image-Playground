import { useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useDialogLayer } from '../hooks/useDialogLayer'
import { t, useLanguage } from '../lib/i18n'
import { useStore } from '../store'
import { CloseIcon, FavoriteIcon, PlusIcon, SearchIcon } from './icons'
import { PROMPT_CATEGORY_IDS } from '../features/prompts/types'
import type { PromptCategoryId, PromptDraft, PromptEntry } from '../features/prompts/types'
import { derivePromptTitle, usePromptLibraryStore } from '../features/prompts/promptLibraryStore'
import { describePickerTarget, fillPromptFromLibrary, getTargetPrompt } from '../features/prompts/promptApply'

type FilterKey = 'all' | 'favorites' | PromptCategoryId
type SortKey = 'recent' | 'usage' | 'name'

interface EditingState {
  id?: string
  title: string
  content: string
  category: PromptCategoryId
  tagsText: string
  source?: string
}

const INPUT_CLASS = 'block w-full rounded-lg border border-line bg-fill px-3 py-2 text-[13px] leading-relaxed text-fg outline-none transition placeholder:text-fg-faint focus:border-focus-line focus:bg-card'

export default function PromptLibraryModal() {
  useLanguage()
  const picker = usePromptLibraryStore((s) => s.picker)
  const createDraft = usePromptLibraryStore((s) => s.createDraft)
  const isOpen = Boolean(picker || createDraft)
  const close = () => usePromptLibraryStore.getState().closeModal()
  const layer = useDialogLayer(close, 'app-dialogs', isOpen)
  if (!isOpen) return null
  return createPortal(<PromptLibraryDialog onClose={close} />, layer)
}

function PromptLibraryDialog({ onClose }: { onClose: () => void }) {
  const language = useLanguage()
  const entries = usePromptLibraryStore((s) => s.entries)
  const loaded = usePromptLibraryStore((s) => s.loaded)
  const picker = usePromptLibraryStore((s) => s.picker)
  const createDraft = usePromptLibraryStore((s) => s.createDraft)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FilterKey>('all')
  const [sort, setSort] = useState<SortKey>('recent')
  const draftMode = Boolean(createDraft)
  const [editing, setEditing] = useState<EditingState | null>(() => createDraft
    ? { title: '', content: createDraft.content, category: 'main', tagsText: '' }
    : null)
  const contentRef = useRef<HTMLTextAreaElement>(null)

  const showToast = useStore.getState().showToast
  const categoryLabel = (id: PromptCategoryId) => t(`promptLibrary.categories.${id}`)

  const counts = useMemo(() => {
    const result: Record<FilterKey, number> = { all: entries.length, favorites: 0, main: 0, detail: 0, model: 0, scene: 0, retouch: 0 }
    for (const entry of entries) {
      result[entry.category] += 1
      if (entry.favorite) result.favorites += 1
    }
    return result
  }, [entries])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = entries.filter((entry) => {
      if (filter === 'favorites' && !entry.favorite) return false
      if (filter !== 'all' && filter !== 'favorites' && entry.category !== filter) return false
      if (!q) return true
      const haystack = `${entry.title}\n${entry.content}\n${entry.tags.join(' ')}\n${categoryLabel(entry.category)}`.toLowerCase()
      return haystack.includes(q)
    })
    const sorted = [...list]
    if (sort === 'usage') {
      sorted.sort((a, b) => b.usageCount - a.usageCount || (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) || a.title.localeCompare(b.title, 'zh-CN'))
    } else if (sort === 'name') {
      sorted.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
    } else {
      sorted.sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) || b.createdAt - a.createdAt)
    }
    return sorted
    // language 变化时分类名参与搜索的文本也会变化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, filter, query, sort, language])

  const startNew = () => {
    setEditing({
      title: '',
      content: '',
      category: filter !== 'all' && filter !== 'favorites' ? filter : 'main',
      tagsText: '',
    })
  }

  const startEdit = (entry: PromptEntry) => {
    setEditing({
      id: entry.id,
      title: entry.title,
      content: entry.content,
      category: entry.category,
      tagsText: entry.tags.join('，'),
      source: entry.source,
    })
  }

  const submitEditing = () => {
    if (!editing) return
    const content = editing.content.trim()
    if (!content) {
      showToast(t('promptLibrary.contentRequired'), 'info')
      contentRef.current?.focus()
      return
    }
    const draft: PromptDraft = {
      title: editing.title.trim() || derivePromptTitle(content),
      content,
      category: editing.category,
      tags: editing.tagsText.split(/[,，]/),
      ...(editing.source ? { source: editing.source } : {}),
    }
    if (editing.id) {
      usePromptLibraryStore.getState().updatePrompt(editing.id, draft)
    } else {
      usePromptLibraryStore.getState().addPrompt(draft)
    }
    showToast(t('promptLibrary.promptSaved', { title: draft.title }), 'success')
    if (draftMode) {
      onClose()
      return
    }
    setEditing(null)
  }

  const cancelEditing = () => {
    if (draftMode) {
      onClose()
      return
    }
    setEditing(null)
  }

  const askDelete = (entry: PromptEntry) => {
    useStore.getState().setConfirmDialog({
      title: t('promptLibrary.deletePrompt'),
      message: t('promptLibrary.deleteMessage', { title: entry.title }),
      tone: 'danger',
      action: () => {
        usePromptLibraryStore.getState().removePrompt(entry.id)
        useStore.getState().showToast(t('promptLibrary.deleted', { title: entry.title }), 'success')
      },
    })
  }

  const clearFilters = () => {
    setQuery('')
    setFilter('all')
  }

  const targetLabel = picker ? describePickerTarget(picker) : ''
  const currentPrompt = picker ? getTargetPrompt(picker) : ''
  const sideItems: Array<{ key: FilterKey; label: string }> = [
    { key: 'all', label: t('promptLibrary.filterAll') },
    { key: 'favorites', label: t('promptLibrary.filterFavorites') },
    ...PROMPT_CATEGORY_IDS.map((id) => ({ key: id as FilterKey, label: categoryLabel(id) })),
  ]

  return (
    <div
      data-no-drag-select
      className="modal-shell"
      onClick={onClose}
    >
      <div className="modal-backdrop" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('promptLibrary.title')}
        className="modal-panel relative z-10 flex h-[min(740px,88vh)] w-full max-w-[min(1060px,96vw)] flex-col overflow-hidden animate-confirm-in"
        onClick={(e) => e.stopPropagation()}
      >
        {editing ? (
          <PromptEditor
            editing={editing}
            draftMode={draftMode}
            inputRef={contentRef}
            onChange={setEditing}
            onCancel={cancelEditing}
            onSave={submitEditing}
          />
        ) : (
          <>
            <header className="flex items-center gap-3 border-b border-line px-4 py-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-[15px] font-semibold tracking-tight text-fg">{t('promptLibrary.title')}</h2>
                {targetLabel && <p className="mt-0.5 truncate text-xs text-fg-muted">{targetLabel}</p>}
              </div>
              <button
                type="button"
                onClick={startNew}
                className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-blue-500 px-3 text-[12.5px] font-medium text-white shadow-[0_1px_2px_rgb(0_122_255/0.35)] transition-colors hover:bg-blue-600"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                {t('promptLibrary.newPrompt')}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('common.close')}
                title={t('common.close')}
                className="modal-close p-1.5"
              >
                <CloseIcon className="h-5 w-5" />
              </button>
            </header>

            {picker && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-fill/60 px-4 py-2 text-xs">
                <span className="min-w-0 max-w-full truncate text-fg-secondary">
                  <span className="text-fg-muted">{t('promptLibrary.currentPrompt')}</span>
                  {currentPrompt.trim() || t('promptLibrary.currentEmpty')}
                </span>
                <span className="ml-auto text-[11px] text-fg-faint">{t('promptLibrary.fillHint')}</span>
              </div>
            )}

            <div className="flex min-h-0 flex-1">
              <aside className="custom-scrollbar w-28 shrink-0 overflow-y-auto border-r border-line p-2 sm:w-36">
                {sideItems.map((item) => {
                  const active = filter === item.key
                  const separator = item.key === 'main'
                  return (
                    <div key={item.key}>
                      {separator && <div className="my-1.5 h-px bg-line" />}
                      <button
                        type="button"
                        onClick={() => setFilter(item.key)}
                        className={`mb-0.5 flex w-full items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                          active ? 'bg-tint-blue font-medium text-tone-blue' : 'text-fg-secondary hover:bg-fill hover:text-fg'
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        <span className={`shrink-0 text-[10.5px] tabular-nums ${active ? 'text-tone-blue' : 'text-fg-faint'}`}>{counts[item.key]}</span>
                      </button>
                    </div>
                  )
                })}
              </aside>

              <section className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-center gap-2 px-3 pt-3 pb-2">
                  <label className="relative min-w-0 flex-1">
                    <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-fg-faint" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={t('promptLibrary.searchPlaceholder')}
                      aria-label={t('promptLibrary.searchPlaceholder')}
                      autoFocus
                      className={`${INPUT_CLASS} h-8 py-1 pl-8 text-xs`}
                    />
                  </label>
                  <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-fg-muted">
                    <span className="hidden sm:inline">{t('promptLibrary.sortLabel')}</span>
                    <select
                      value={sort}
                      onChange={(e) => setSort(e.target.value as SortKey)}
                      aria-label={t('promptLibrary.sortLabel')}
                      className="h-8 rounded-lg border border-line bg-card px-2 text-xs text-fg-body outline-none focus:border-focus-line"
                    >
                      <option value="recent">{t('promptLibrary.sortRecent')}</option>
                      <option value="usage">{t('promptLibrary.sortUsage')}</option>
                      <option value="name">{t('promptLibrary.sortName')}</option>
                    </select>
                  </label>
                </div>
                <div className="px-3.5 pb-1.5 text-[11px] text-fg-faint">{t('promptLibrary.count', { count: filtered.length })}</div>

                <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-3 pb-3">
                  {!loaded ? (
                    <div className="py-16 text-center text-xs text-fg-muted">{t('common.loading')}</div>
                  ) : entries.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 py-16 text-center">
                      <b className="text-sm text-fg">{t('promptLibrary.emptyTitle')}</b>
                      <p className="text-xs text-fg-muted">{t('promptLibrary.emptyHint')}</p>
                    </div>
                  ) : filtered.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 py-16 text-center">
                      <b className="text-sm text-fg">{t('promptLibrary.emptySearch')}</b>
                      <p className="text-xs text-fg-muted">{t('promptLibrary.emptySearchHint')}</p>
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="mt-1 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-fg transition-colors hover:bg-fill"
                      >
                        {t('promptLibrary.clearFilters')}
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-2">
                      {filtered.map((entry) => (
                        <PromptCard
                          key={entry.id}
                          entry={entry}
                          categoryLabel={categoryLabel(entry.category)}
                          canFill={Boolean(picker)}
                          onFill={() => { fillPromptFromLibrary(entry, 'replace') }}
                          onAppend={() => { fillPromptFromLibrary(entry, 'append') }}
                          onEdit={() => startEdit(entry)}
                          onDelete={() => askDelete(entry)}
                          onToggleFavorite={() => usePromptLibraryStore.getState().toggleFavorite(entry.id)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function PromptCard({ entry, categoryLabel, canFill, onFill, onAppend, onEdit, onDelete, onToggleFavorite }: {
  entry: PromptEntry
  categoryLabel: string
  canFill: boolean
  onFill: () => void
  onAppend: () => void
  onEdit: () => void
  onDelete: () => void
  onToggleFavorite: () => void
}) {
  const favoriteLabel = entry.favorite ? t('promptLibrary.unfavorite') : t('promptLibrary.favorite')
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onFill}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onFill()
        }
      }}
      className="flex cursor-pointer flex-col gap-2 rounded-xl border border-line bg-card p-3 text-left transition-colors hover:border-focus-line hover:shadow-sm focus-visible:border-focus-line focus-visible:outline-none"
    >
      <div className="flex items-start gap-2">
        <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-fg">{entry.title}</h3>
        {canFill && (
          <span className="hidden shrink-0 rounded-md bg-tint-blue px-1.5 py-0.5 text-[10.5px] font-medium text-tone-blue sm:inline">
            {t('promptLibrary.fill')}
          </span>
        )}
        <button
          type="button"
          aria-label={favoriteLabel}
          title={favoriteLabel}
          onClick={(e) => { e.stopPropagation(); onToggleFavorite() }}
          className="shrink-0 rounded-md p-0.5 transition-colors hover:bg-fill"
        >
          <FavoriteIcon filled={entry.favorite} className={`h-4 w-4 ${entry.favorite ? 'text-tone-amber' : 'text-fg-faint'}`} />
        </button>
      </div>
      <p className="line-clamp-3 text-xs leading-relaxed text-fg-secondary">{entry.content}</p>
      <div className="flex flex-wrap items-center gap-1">
        <span className="rounded-md bg-fill px-1.5 py-0.5 text-[10.5px] text-fg-muted">{categoryLabel}</span>
        {entry.tags.slice(0, 4).map((tag) => (
          <span key={tag} className="rounded-md bg-fill px-1.5 py-0.5 text-[10.5px] text-fg-muted">#{tag}</span>
        ))}
      </div>
      <div className="mt-auto flex items-center justify-between gap-2 pt-1 text-[11px] text-fg-faint">
        <span className="truncate">{entry.usageCount > 0 ? t('promptLibrary.usedCount', { count: entry.usageCount }) : ''}</span>
        <div className="flex shrink-0 items-center gap-0.5">
          {canFill && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onAppend() }}
              className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-fg-secondary transition-colors hover:bg-fill hover:text-fg"
            >
              {t('promptLibrary.append')}
            </button>
          )}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onEdit() }}
            className="rounded-md px-1.5 py-0.5 text-[11px] text-fg-muted transition-colors hover:bg-fill hover:text-fg"
          >
            {t('common.edit')}
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onDelete() }}
            className="rounded-md px-1.5 py-0.5 text-[11px] text-fg-muted transition-colors hover:bg-danger-soft hover:text-tone-red"
          >
            {t('common.delete')}
          </button>
        </div>
      </div>
    </div>
  )
}

function PromptEditor({ editing, draftMode, inputRef, onChange, onCancel, onSave }: {
  editing: EditingState
  draftMode: boolean
  inputRef: RefObject<HTMLTextAreaElement | null>
  onChange: (editing: EditingState) => void
  onCancel: () => void
  onSave: () => void
}) {
  const title = editing.id ? t('promptLibrary.editPrompt') : draftMode ? t('promptLibrary.draftPrompt') : t('promptLibrary.newPrompt')
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-3">
        {!draftMode && (
          <button
            type="button"
            onClick={onCancel}
            aria-label={t('common.cancel')}
            title={t('common.cancel')}
            className="modal-close p-1.5"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        )}
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight text-fg">{title}</h2>
        <button
          type="button"
          onClick={onCancel}
          className="h-8 shrink-0 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg transition-colors hover:bg-fill"
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          onClick={onSave}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-blue-500 px-3.5 text-xs font-medium text-white shadow-[0_1px_2px_rgb(0_122_255/0.35)] transition-colors hover:bg-blue-600"
        >
          {t('common.save')}
        </button>
      </header>
      <div className="custom-scrollbar min-h-0 flex-1 space-y-3.5 overflow-y-auto p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
          <label className="block">
            <span className="mb-1.5 block text-[11.5px] font-medium text-fg-muted">{t('promptLibrary.nameLabel')}</span>
            <input
              value={editing.title}
              onChange={(e) => onChange({ ...editing, title: e.target.value })}
              placeholder={t('promptLibrary.namePlaceholder')}
              autoFocus={!draftMode}
              maxLength={80}
              className={INPUT_CLASS}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[11.5px] font-medium text-fg-muted">{t('promptLibrary.categoryLabel')}</span>
            <select
              value={editing.category}
              onChange={(e) => onChange({ ...editing, category: e.target.value as PromptCategoryId })}
              className={`${INPUT_CLASS} h-[38px]`}
            >
              {PROMPT_CATEGORY_IDS.map((id) => (
                <option key={id} value={id}>{t(`promptLibrary.categories.${id}`)}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-[11.5px] font-medium text-fg-muted">{t('promptLibrary.tagsLabel')}</span>
          <input
            value={editing.tagsText}
            onChange={(e) => onChange({ ...editing, tagsText: e.target.value })}
            placeholder={t('promptLibrary.tagsPlaceholder')}
            className={INPUT_CLASS}
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[11.5px] font-medium text-fg-muted">{t('promptLibrary.contentLabel')}</span>
          <textarea
            ref={inputRef}
            value={editing.content}
            onChange={(e) => onChange({ ...editing, content: e.target.value })}
            placeholder={t('promptLibrary.contentPlaceholder')}
            rows={12}
            autoFocus={draftMode}
            spellCheck={false}
            className={`${INPUT_CLASS} min-h-[220px] resize-y`}
          />
        </label>
        {editing.source && (
          <p className="text-[11px] text-fg-faint">{t('promptLibrary.sourceLabel', { source: editing.source })}</p>
        )}
      </div>
    </div>
  )
}
