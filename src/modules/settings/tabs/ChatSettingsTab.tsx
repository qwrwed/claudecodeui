import { useTranslation } from 'react-i18next';

import { useUiPreferences, useSetUiPreference } from '@/shared/context/UiPreferencesContext';
import SettingsCard from '@/modules/settings/SettingsCard';
import SettingsRow from '@/modules/settings/SettingsRow';
import SettingsSection from '@/modules/settings/SettingsSection';
import SettingsToggle from '@/modules/settings/SettingsToggle';

/**
 * Rendered by Settings for the "chat" tab: how the chat shows tool calls and
 * how the composer sends. The same toggles as the Quick Settings drawer, so
 * every global setting can also be found in the Settings window.
 */
export default function ChatSettingsTab() {
  const { t } = useTranslation('settings');
  const preferences = useUiPreferences();
  const setPreference = useSetUiPreference();

  return (
    <div className="space-y-8">
      <SettingsSection title={t('quickSettings.sections.inputSettings')}>
        <SettingsCard divided>
          {/* A choice between two actions, so a picker naming both rather
              than an on/off toggle. Stored as the boolean `enterSteers`. */}
          <SettingsRow
            label={t('quickSettings.enterDuringTurn.label')}
            description={t('quickSettings.enterDuringTurnDescription')}
          >
            <select
              value={preferences.enterSteers ? 'steer' : 'queue'}
              onChange={(event) => setPreference('enterSteers', event.target.value === 'steer')}
              aria-label={t('quickSettings.enterDuringTurn.label')}
              className="w-full touch-manipulation rounded-lg border border-input bg-card p-2.5 text-sm text-foreground focus:border-primary focus:ring-1 focus:ring-primary sm:w-44"
            >
              <option value="queue">{t('quickSettings.enterDuringTurn.queue')}</option>
              <option value="steer">{t('quickSettings.enterDuringTurn.steer')}</option>
            </select>
          </SettingsRow>
          <SettingsRow
            label={t('quickSettings.sendByCtrlEnter')}
            description={t('quickSettings.sendByCtrlEnterDescription')}
          >
            <SettingsToggle
              checked={preferences.sendByCtrlEnter}
              onChange={(value) => setPreference('sendByCtrlEnter', value)}
              ariaLabel={t('quickSettings.sendByCtrlEnter')}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t('quickSettings.sections.toolDisplay')}>
        <SettingsCard divided>
          <SettingsRow label={t('quickSettings.showRawParameters')}>
            <SettingsToggle
              checked={preferences.showRawParameters}
              onChange={(value) => setPreference('showRawParameters', value)}
              ariaLabel={t('quickSettings.showRawParameters')}
            />
          </SettingsRow>
          <SettingsRow label={t('quickSettings.showThinking')}>
            <SettingsToggle
              checked={preferences.showThinking}
              onChange={(value) => setPreference('showThinking', value)}
              ariaLabel={t('quickSettings.showThinking')}
            />
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
    </div>
  );
}
