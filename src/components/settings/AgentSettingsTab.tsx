import { useState, type FormEvent } from 'react'
import { Trans } from 'react-i18next'
import {
  DEFAULT_AGENT_MAX_TOOL_ROUNDS,
  type AgentApiConfigMode,
  type ApiProfile,
  type AppSettings,
} from '../../types'
import { getEffectiveImageGenerationModel } from '../../domain/image'
import { isApiProxyAvailable, isApiProxyLocked, readClientDevProxyConfig } from '../../lib/devProxy'
import { getPresetProfileIds, isPresetConfigOnlyEnabled, isPresetAgentFieldLocked } from '../../lib/presetConfig'
import { getApiProfileDisplayName } from '../../lib/profileDisplay'
import { getApiProviderDisplayLabel } from '../../lib/providerDisplay'
import { DEFAULT_RESPONSES_MODEL, createDefaultOpenAIProfile, isAgentTextApiProfile } from '../../providers/profileConfig'
import { findProviderAdapter } from '../../providers/registry'
import { resolveAgentProfile } from '../../store/settingsSchema'
import { BoundedNumberInput } from '../BoundedNumberInput'
import { PasswordInput } from '../PasswordInput'
import Select from '../Select'
import { Switch } from '../Switch'
import {
  SETTING_ACTION_BUTTON_CLASS,
  SETTING_INPUT_CLASS,
  SETTING_NUMBER_SM_CLASS,
  SETTING_SELECT_SM_CLASS,
  SETTING_SELECT_WRAPPER_CLASS,
  SettingRow,
} from './settingFields'
import { i18n, t, useLanguage } from '../../lib/i18n'

interface AgentSettingsTabProps {
  draft: AppSettings
  commitSettings: (nextDraft: AppSettings) => void
}

type TextConfigEditor = 'new' | 'edit' | null

interface TextConfigForm {
  baseUrl: string
  apiKey: string
  model: string
}

export default function AgentSettingsTab({
  draft,
  commitSettings,
}: AgentSettingsTabProps) {
  useLanguage()
  const apiProxyConfig = readClientDevProxyConfig()
  const apiProxyAvailable = isApiProxyAvailable(apiProxyConfig)
  const apiProxyLocked = isApiProxyLocked(apiProxyConfig)
  const presetConfigOnly = isPresetConfigOnlyEnabled()
  const presetProfileIds = getPresetProfileIds()
  const agentProfiles = draft.profiles
    .filter((profile) => {
      if (presetConfigOnly && !presetProfileIds.has(profile.id)) return false
      if (!profile.apiKey.trim()) return false
      const features = findProviderAdapter(draft, profile.provider)?.features
      if (profile.baseUrl.trim() || features?.optionalBaseUrl) return true
      return apiProxyAvailable && features?.apiProxy && (apiProxyLocked || profile.apiProxy)
    })
  const getTextProfilesForMode = (mode: AgentApiConfigMode) => agentProfiles.filter((profile) => isAgentTextApiProfile(profile, mode))
  const getEffectiveTextModel = (profile: ApiProfile, mode: AgentApiConfigMode) =>
    resolveAgentProfile(draft, profile, 'text', mode).model || DEFAULT_RESPONSES_MODEL
  const getEffectiveImageModel = (profile: ApiProfile) => {
    const resolved = resolveAgentProfile(draft, profile, 'image', 'hybrid')
    return getEffectiveImageGenerationModel(resolved) || resolved.model
  }
  const agentTextProfiles = getTextProfilesForMode(draft.agentApiConfigMode)
  const selectedAgentTextProfile = agentTextProfiles.find((profile) => profile.id === draft.agentTextProfileId)
    ?? null
  const selectedAgentImageProfile = agentProfiles.find((profile) => profile.id === draft.agentImageProfileId)
    ?? null
  const agentTextProfileOptions = agentTextProfiles.map((profile) => ({
    label: `${getApiProfileDisplayName(profile)} · ${getApiProviderDisplayLabel(draft, profile.provider)} · ${getEffectiveTextModel(profile, draft.agentApiConfigMode)}`,
    value: profile.id,
  }))
  const agentImageProfileOptions = agentProfiles.map((profile) => ({
    label: `${getApiProfileDisplayName(profile)} · ${getApiProviderDisplayLabel(draft, profile.provider)} · ${getEffectiveImageModel(profile)}`,
    value: profile.id,
  }))
  const textProfileLocked = presetConfigOnly || isPresetAgentFieldLocked('textProfileId')

  const [textEditor, setTextEditor] = useState<TextConfigEditor>(agentTextProfileOptions.length === 0 ? 'new' : null)
  const [textForm, setTextForm] = useState<TextConfigForm>(() => {
    const activeProfile = draft.profiles.find((profile) => profile.id === draft.activeProfileId)
    return {
      baseUrl: selectedAgentTextProfile?.baseUrl ?? activeProfile?.baseUrl ?? '',
      apiKey: selectedAgentTextProfile?.apiKey ?? activeProfile?.apiKey ?? '',
      model: selectedAgentTextProfile?.model ?? DEFAULT_RESPONSES_MODEL,
    }
  })
  const [textFormError, setTextFormError] = useState('')

  const openTextEditor = (kind: 'new' | 'edit') => {
    const activeProfile = draft.profiles.find((profile) => profile.id === draft.activeProfileId)
    setTextForm({
      baseUrl: kind === 'edit' ? selectedAgentTextProfile?.baseUrl ?? '' : activeProfile?.baseUrl ?? '',
      apiKey: kind === 'edit' ? selectedAgentTextProfile?.apiKey ?? '' : activeProfile?.apiKey ?? '',
      model: kind === 'edit' ? selectedAgentTextProfile?.model ?? DEFAULT_RESPONSES_MODEL : DEFAULT_RESPONSES_MODEL,
    })
    setTextFormError('')
    setTextEditor(kind)
  }

  const saveTextConfig = (event: FormEvent) => {
    event.preventDefault()
    const baseUrl = textForm.baseUrl.trim()
    const apiKey = textForm.apiKey.trim()
    const model = textForm.model.trim() || DEFAULT_RESPONSES_MODEL
    if (!baseUrl || !apiKey || !model) {
      setTextFormError(t('agentSettingsTab.textConfigMissingFields'))
      return
    }
    if (textEditor === 'edit' && selectedAgentTextProfile) {
      commitSettings({
        ...draft,
        profiles: draft.profiles.map((profile) =>
          profile.id === selectedAgentTextProfile.id ? { ...profile, baseUrl, apiKey, model } : profile),
      })
    } else {
      const id = `agent-text-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const profile = createDefaultOpenAIProfile({
        id,
        name: t('agentSettingsTab.textConfigDefaultName'),
        provider: 'openai',
        apiMode: 'responses',
        baseUrl,
        apiKey,
        model,
        showInModelList: false,
        imageGenerationModel: '',
      })
      commitSettings({
        ...draft,
        profiles: [...draft.profiles, profile],
        agentApiConfigMode: draft.agentApiConfigMode === 'off' ? 'native' : draft.agentApiConfigMode,
        agentTextProfileId: id,
      })
    }
    setTextFormError('')
    setTextEditor(null)
  }

  const updateAgentApiConfigMode = (mode: AgentApiConfigMode) => {
    const nextTextProfiles = getTextProfilesForMode(mode)
    const currentTextProfile = nextTextProfiles.find((profile) => profile.id === draft.agentTextProfileId)
    commitSettings({
      ...draft,
      agentApiConfigMode: mode,
      agentTextProfileId: mode !== 'off'
        ? currentTextProfile?.id
          ?? nextTextProfiles.find((profile) => profile.id === draft.activeProfileId)?.id
          ?? nextTextProfiles[0]?.id
          ?? null
        : draft.agentTextProfileId,
      agentImageProfileId: mode === 'hybrid'
        ? selectedAgentImageProfile?.id
          ?? agentProfiles.find((profile) => profile.id === draft.activeProfileId)?.id
          ?? agentProfiles[0]?.id
          ?? null
        : draft.agentImageProfileId,
    })
  }

  return (
    <div className="space-y-4">
      <SettingRow
        label={t('agentSettingsTab.useSeparateApiConfigurations')}
        control={(
          <div className={SETTING_SELECT_WRAPPER_CLASS}>
            <Select
              fitOptions
              value={draft.agentApiConfigMode}
              disabled={isPresetAgentFieldLocked('apiConfigMode')}
              onChange={(value) => updateAgentApiConfigMode(value as AgentApiConfigMode)}
              options={[
                { label: t('common.off'), value: 'off' },
                { label: t('agentSettingsTab.native'), value: 'native' },
                { label: t('agentSettingsTab.hybrid'), value: 'hybrid' },
              ]}
              className={SETTING_SELECT_SM_CLASS}
            />
          </div>
        )}
        description={(
          <div className="space-y-1">
            {(['apiConfigMode', 'textProfileId', 'imageProfileId'] as const).some(isPresetAgentFieldLocked) && (
              <div>{t('agentSettingsTab.someOptionsAreLockedByTheDeployment')}</div>
            )}
            <div>{t('agentSettingsTab.ifYourConfigurationDoesnTSupportNative')}</div>
            <div>
              <Trans
                i18n={i18n}
                i18nKey="agentSettingsTab.nativeModeDescription"
                components={{ code: <code className="inline-code text-[10px]" /> }}
              />
            </div>
            <div>{t('agentSettingsTab.hybridConfigureTheTextAndImageModels')}</div>
          </div>
        )}
      />

      {draft.agentApiConfigMode !== 'off' && (
        <>
          <SettingRow
            label={t('agentSettingsTab.textModelApiConfiguration')}
            control={(
              <div className="flex items-center gap-2">
                {agentTextProfileOptions.length > 0 ? (
                  <div className={SETTING_SELECT_WRAPPER_CLASS}>
                    <Select
                      fitOptions
                      value={selectedAgentTextProfile?.id ?? t('agentSettingsTab.selectAConfiguration')}
                      disabled={isPresetAgentFieldLocked('textProfileId')}
                      onChange={(value) => commitSettings({ ...draft, agentTextProfileId: String(value) })}
                      options={agentTextProfileOptions}
                      showValueTooltips
                      className={SETTING_SELECT_SM_CLASS}
                    />
                  </div>
                ) : (
                  <div className="w-full truncate whitespace-nowrap rounded-xl border border-transparent bg-fill px-3 py-1.5 text-center text-xs text-fg-body transition-all duration-200">
                    {t('agentSettingsTab.noConfigurationsAvailable')}
                  </div>
                )}
                {!textProfileLocked && (
                  <button
                    type="button"
                    className={SETTING_ACTION_BUTTON_CLASS}
                    onClick={() => openTextEditor(agentTextProfileOptions.length > 0 ? 'edit' : 'new')}
                  >
                    {agentTextProfileOptions.length > 0
                      ? t('agentSettingsTab.editTextConfig')
                      : t('agentSettingsTab.addTextConfig')}
                  </button>
                )}
              </div>
            )}
            description={draft.agentApiConfigMode === 'hybrid'
              ? t('agentSettingsTab.forChatAndToolCallsSupportsText')
              : t('agentSettingsTab.forChatAndToolCallsRequiresA')}
          />

          {textEditor && !textProfileLocked && (
            <form onSubmit={saveTextConfig} className="space-y-3 rounded-2xl border border-line bg-fill p-4">
              <div>
                <div className="text-sm font-medium text-fg-body">
                  {t(textEditor === 'edit' ? 'agentSettingsTab.textConfigEditTitle' : 'agentSettingsTab.textConfigNewTitle')}
                </div>
                <div className="mt-1 text-xs leading-relaxed text-fg-muted">
                  {t('agentSettingsTab.textConfigFormHint')}
                </div>
              </div>
              <label className="block space-y-1">
                <span className="text-xs text-fg-secondary">{t('agentSettingsTab.baseUrl')}</span>
                <input
                  type="text"
                  value={textForm.baseUrl}
                  onChange={(event) => setTextForm((form) => ({ ...form, baseUrl: event.target.value }))}
                  placeholder="https://api.openai.com/v1"
                  className={SETTING_INPUT_CLASS}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-fg-secondary">{t('agentSettingsTab.apiKey')}</span>
                <PasswordInput
                  value={textForm.apiKey}
                  onChange={(event) => setTextForm((form) => ({ ...form, apiKey: event.target.value }))}
                  placeholder="sk-..."
                  className={SETTING_INPUT_CLASS}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-fg-secondary">{t('agentSettingsTab.model')}</span>
                <input
                  type="text"
                  value={textForm.model}
                  onChange={(event) => setTextForm((form) => ({ ...form, model: event.target.value }))}
                  placeholder={DEFAULT_RESPONSES_MODEL}
                  className={SETTING_INPUT_CLASS}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              {textFormError && <div className="text-xs text-red-400">{textFormError}</div>}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  className={SETTING_ACTION_BUTTON_CLASS}
                  onClick={() => setTextEditor(null)}
                >
                  {t('agentSettingsTab.cancel')}
                </button>
                <button
                  type="submit"
                  className="rounded-xl btn-primary px-3 py-1.5 text-xs font-medium text-white transition"
                >
                  {t('agentSettingsTab.saveTextConfig')}
                </button>
              </div>
            </form>
          )}

          {draft.agentApiConfigMode === 'hybrid' && (
            <SettingRow
              label={t('agentSettingsTab.imageModelApiConfiguration')}
              control={(
                <div className={SETTING_SELECT_WRAPPER_CLASS}>
                  {agentImageProfileOptions.length > 0 ? (
                    <Select
                      fitOptions
                      value={selectedAgentImageProfile?.id ?? t('agentSettingsTab.selectAConfiguration')}
                      disabled={isPresetAgentFieldLocked('imageProfileId')}
                      onChange={(value) => commitSettings({ ...draft, agentImageProfileId: String(value) })}
                      options={agentImageProfileOptions}
                      showValueTooltips
                      className={SETTING_SELECT_SM_CLASS}
                    />
                  ) : (
                    <div className="w-full truncate whitespace-nowrap rounded-xl border border-transparent bg-fill px-3 py-1.5 text-center text-xs text-fg-body transition-all duration-200">
                      {t('agentSettingsTab.noConfigurationsAvailable')}
                    </div>
                  )}
                </div>
              )}
              description={t('agentSettingsTab.forImageGenerationSupportsAllApiConfiguration')}
            />
          )}
        </>
      )}

      <SettingRow
        label={t('agentSettingsTab.maxToolCallRounds')}
        control={(
          <div className="w-20 shrink-0">
            <BoundedNumberInput
              label={t('agentSettingsTab.maxToolCallRounds')}
              value={draft.agentMaxToolRounds}
              min={1}
              max={50}
              emptyValue={DEFAULT_AGENT_MAX_TOOL_ROUNDS}
              onCommit={(agentMaxToolRounds) => commitSettings({ ...draft, agentMaxToolRounds })}
              className={SETTING_NUMBER_SM_CLASS}
            />
          </div>
        )}
        description={t('agentSettingsTab.defaultLimitsConsecutiveToolCallsByThe', { value: DEFAULT_AGENT_MAX_TOOL_ROUNDS })}
      />

      <SettingRow
        label={t('agentSettingsTab.webSearch')}
        control={(
          <Switch
            checked={draft.agentWebSearch}
            onChange={(checked) => commitSettings({ ...draft, agentWebSearch: checked })}
            label={t('agentSettingsTab.webSearch')}
          />
        )}
        description={t('agentSettingsTab.letsTheAgentSearchTheWebOr')}
      />
    </div>
  )
}
