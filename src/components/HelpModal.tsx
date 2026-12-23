import { createPortal } from 'react-dom'
import { Trans } from 'react-i18next'
import { i18n, t, useLanguage } from '../lib/i18n'
import type { AppMode } from '../types'
import { useDialogLayer } from '../hooks/useDialogLayer'
import { isTauri } from '../lib/platform'
import { CloseIcon, GithubIcon, HelpCircleIcon, LinkIcon } from './icons'

interface HelpModalProps {
  appMode: AppMode
  onClose: () => void
}

export default function HelpModal({ appMode, onClose }: HelpModalProps) {
  useLanguage()
  const isAgentMode = appMode === 'agent'
  const hasDialogRoot = typeof document !== 'undefined' && Boolean(document.getElementById('app-dialogs'))
  const layer = useDialogLayer(onClose, 'app-dialogs', hasDialogRoot)

  const content = (
    <div
      data-no-drag-select
      className="modal-shell z-[100]"
      onClick={onClose}
    >
      <div className="modal-backdrop" />
      <div
        className="relative z-10 w-full max-w-md modal-panel p-5 animate-modal-in flex flex-col max-h-[85vh] custom-scrollbar"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-center justify-between gap-4">
          <h3 className="text-base font-bold text-fg flex items-center gap-2">
            <HelpCircleIcon className="w-5 h-5 text-blue-500" />
            {t('helpModal.userGuide')}
          </h3>
          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              className="modal-close"
              aria-label={t('common.close')}
            >
              <CloseIcon className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain mb-6 text-sm leading-relaxed text-fg-secondary space-y-6 custom-scrollbar pr-2 [scrollbar-gutter:stable]">
          {isAgentMode && (
            <>
              <section>
                <div className="space-y-4">
                  <ul className="list-disc pl-4 space-y-2">
                    <li>
                      <Trans
                        i18n={i18n}
                        i18nKey="helpModal.agentNativeAndHybridGuide"
                        components={{
                          settings: <strong className="font-semibold" />,
                          hybrid: <strong className="font-semibold" />,
                        }}
                      />
                    </li>
                    <li>
                      <Trans
                        i18n={i18n}
                        i18nKey="helpModal.agentWebSearchGuide"
                        components={{ settings: <strong className="font-semibold" /> }}
                      />
                    </li>
                    <li>
                      <Trans
                        i18n={i18n}
                        i18nKey="helpModal.agentMentionGuide"
                        components={{ at: <strong className="text-tone-blue font-medium" /> }}
                      />
                    </li>
                    <li>{t('helpModal.afterResendingOrEditingAMessageSwitch')}</li>
                    <li>{t('helpModal.generatedImagesAppearInTheGalleryBy')}</li>
                  </ul>
                </div>
              </section>
            </>
          )}
          {isTauri && (
            <section>
              <h4 className="mb-4 text-sm font-bold text-fg flex items-center gap-1.5">
                <LinkIcon className="w-4 h-4 text-fg-faint" />
                {t('helpModal.importConfigurationLinks')}
              </h4>
              <ul className="list-disc pl-4 space-y-2">
                <li>
                  <Trans
                    i18n={i18n}
                    i18nKey="helpModal.importLinkClipboardGuide"
                    components={{ accent: <strong className="text-tone-blue font-medium" /> }}
                  />
                </li>
                <li>
                  <Trans
                    i18n={i18n}
                    i18nKey="helpModal.importLinkProtocolGuide"
                    components={{ code: <code className="inline-code text-[0.85em]" /> }}
                  />
                </li>
              </ul>
            </section>
          )}
        </div>

        <div className="pt-4 border-t border-line flex justify-center">
          <a
            href="https://github.com/CookSleep/gpt_image_playground"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 text-sm font-medium text-fg-muted hover:text-fg transition-colors group"
          >
            <GithubIcon className="w-5 h-5 group-hover:scale-110 transition-transform" />
            {t('common.authorHandle')}
          </a>
        </div>
      </div>
    </div>
  )

  return hasDialogRoot ? createPortal(content, layer) : content
}
