import { useTranslation } from 'react-i18next'
import { Popover } from '@/components/ui/Popover'
import { IconSettings } from '@/components/icons/Icons'
import { FormField } from '@/components/ui/FormField'
import { SelectField } from '@/components/ui/SelectField'
import type {
  AssistantPreferences,
  EvidenceAction,
} from '../preferences'
import './AssistantSettingsPopover.css'

type AssistantSettingsPopoverProps = {
  prefs: AssistantPreferences
  onChange: (next: AssistantPreferences) => void
}

export function AssistantSettingsPopover({
  prefs,
  onChange,
}: AssistantSettingsPopoverProps) {
  const { t } = useTranslation()

  return (
    <Popover
      label={t('ai.assistant.settingsTitle')}
      trigger={<IconSettings />}
      triggerClassName="ai-assistant-settings-trigger ai-assistant-icon ai-panel-toggle"
      panelClassName="ai-assistant-settings"
      width={304}
      align="end"
    >
      <header className="ai-assistant-settings__header">
        <h3>{t('ai.assistant.settingsTitle')}</h3>
        <p>{t('ai.assistant.settingsHint')}</p>
      </header>
      <FormField
        htmlFor="evidence-action"
        label={t('ai.assistant.settingsEvidenceAction')}
        hint={t('ai.assistant.settingsEvidenceActionHint')}
      >
        <SelectField
          id="evidence-action"
          label={t(
            'ai.assistant.settingsEvidenceAction',
            'Evidence click action',
          )}
          value={prefs.evidenceAction}
          options={[
            {
              value: 'navigate',
              label: t(
                'ai.assistant.settingsEvidenceNavigate',
                'Open in this tab',
              ),
            },
            {
              value: 'newTab',
              label: t(
                'ai.assistant.settingsEvidenceNewTab',
                'Open in a new tab',
              ),
            },
          ]}
          onChange={(value) =>
            onChange({
              ...prefs,
              evidenceAction: value as EvidenceAction,
            })
          }
        />
      </FormField>
    </Popover>
  )
}
