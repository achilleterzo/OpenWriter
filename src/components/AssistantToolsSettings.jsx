import { useCallback, useEffect, useRef, useState } from 'react'
import { Hammer } from 'lucide-react'
import { t } from '../i18n/index.js'
import { generalWebIsolation, WEB_ISOLATION_PREFERENCE } from '../lib/webIsolation.js'
import { getPreference, setPreference } from '../lib/preferences.js'
import { FieldGroup, selectClass, SwitchRow, ToolSwitches, WebIsolationFields } from './AssistantToolsFields.jsx'

const ai = window.electronAPI?.ai

// Impostazioni > Strumenti, in tre gruppi: gli strumenti che l'assistente può usare; l'Isolamento web (con i permessi sulla scheda dell'utente, vedi
// agentTabAccess.js); le modifiche e i passaggi (approvazione automatica, ragionamento dopo gli strumenti, limite dei passaggi, ripresa automatica). I gruppi
// e i loro testi sono in AssistantToolsFields.jsx, in comune con la scheda Strumenti di un progetto (ProjectSettings.jsx). Valori generali: ogni progetto può scegliere diversamente nelle sue
// impostazioni. Stavano nella pagina AI (AiProviderSettings.jsx), che era diventata troppo lunga; si salvano nelle stesse impostazioni AI.
export default function AssistantToolsSettings() {
  const [settings, setSettings] = useState(null)
  const [autoApprove, setAutoApprove] = useState(() => getPreference('openwriter.autoApprove') === 'on')
  const [webIsolation, setWebIsolation] = useState(generalWebIsolation)
  // Cosa sa fare il modello scelto: serve solo per avvisare se gli strumenti per le immagini restano spenti.
  const [capabilities, setCapabilities] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    ai?.getSettings().then(setSettings).catch((reason) => setError(reason.message))
  }, [])

  const saving = useRef(Promise.resolve())
  const persist = useCallback((next) => {
    setSettings(next)
    saving.current = ai.saveSettings(next).catch((reason) => setError(reason.message))
    return saving.current
  }, [])

  const provider = settings?.provider
  const model = settings?.providers?.[provider]?.model
  useEffect(() => {
    if (!settings?.aiEnabled || !provider) return undefined
    let cancelled = false
    ai.getCapabilities(model, provider).then((value) => { if (!cancelled) setCapabilities(value) }).catch(() => { if (!cancelled) setCapabilities(null) })
    return () => { cancelled = true }
  }, [settings?.aiEnabled, provider, model])

  if (!settings) return error ? <p className="text-sm text-rose-400">{error}</p> : null

  return (
    <section className="grid gap-4 rounded-xl border border-slate-800 bg-slate-950/40 p-6">
      <div className="flex items-center gap-2">
        <Hammer className="text-accent-400" size={20} />
        <h2 className="text-lg font-semibold">{t('Assistant tools')}</h2>
      </div>
      <p className="text-sm text-slate-400">{t('What the assistant can do in your documents and on the web, and how far it can go by itself. These are the defaults for all projects; each project can choose differently in its settings.')}</p>
      {!settings.aiEnabled && <p className="text-xs text-amber-400">{t('The assistant is off: these choices apply when you turn it on in the AI section.')}</p>}
      <FieldGroup legend={t('Tools')} help={t('The tools work with every provider, but small models may use them less reliably.')}>
        <ToolSwitches isOn={(key) => Boolean(settings.tools?.[key])} onChange={(key, value) => persist({ ...settings, tools: { ...settings.tools, [key]: value } })} />
        {settings.tools?.vision && capabilities && !capabilities.vision && (
          <p className="text-xs text-amber-400">{capabilities.known ? t('The selected model does not support images: the image and screenshot tools stay off.') : t('I cannot check whether the model supports images: the image and screenshot tools stay off.')}</p>
        )}
      </FieldGroup>
      <FieldGroup legend={t('Web isolation')}>
        <WebIsolationFields
          checked={webIsolation}
          onChange={(value) => { setWebIsolation(value); setPreference(WEB_ISOLATION_PREFERENCE, value ? 'on' : 'off') }}
          label={t('Browse in a separate session')}
          help={t('The tabs where the assistant and external agents (MCP) browse use a separate, empty session: they do not see your cookies, sign-ins or saved passwords, and it is emptied when OpenWriter closes. Turn it off only if the agents must reach sites where you are signed in. Default for all projects; each project can choose differently in its settings.')}
        />
      </FieldGroup>
      <FieldGroup legend={t('Edits and steps')}>
        <SwitchRow checked={autoApprove} onChange={(value) => { setAutoApprove(value); setPreference('openwriter.autoApprove', value ? 'on' : 'off') }} label={t('Approve the assistant\'s edits for me')} help={t('Default for all projects; each project can choose differently in its settings or from the chat options.')} />
        <label className="flex items-start justify-between gap-3 text-sm text-slate-300">
          <span>{t('Reasoning with the tools')}<span className="block text-xs text-slate-500">{t('After the result of a tool the plan is already made: reasoning less makes the work faster. The level set in the AI section applies to the first step of each request.')}</span></span>
          <select className={selectClass} value={settings.toolReasoning || 'reduced'} onChange={(event) => persist({ ...settings, toolReasoning: event.target.value })}>
            <option value="reduced">{t('Reduced')}</option>
            <option value="none">{t('Off, where possible')}</option>
            <option value="same">{t('Same as set')}</option>
          </select>
        </label>
        <label className="flex items-start justify-between gap-3 text-sm text-slate-300">
          <span>{t('Maximum steps with the tools')}<span className="block text-xs text-slate-500">{t('How many tool calls the assistant can chain for each request. At the limit it asks whether to continue.')}</span></span>
          <select className={selectClass} value={settings.maxToolSteps} onChange={(event) => persist({ ...settings, maxToolSteps: Number(event.target.value) })}>
            {[...new Set([5, 8, 10, 15, 20, 30, 50, settings.maxToolSteps])].sort((left, right) => left - right).map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label className="flex items-start justify-between gap-3 text-sm text-slate-300">
          <span>{t('Tools of a service offered in full')}<span className="block text-xs text-slate-500">{t('A service with more tools switched on than this is not sent tool by tool in every message: the assistant lists them when it needs one, which saves space for the conversation.')}</span></span>
          <select className={selectClass} value={settings.mcpEagerTools || 15} onChange={(event) => persist({ ...settings, mcpEagerTools: Number(event.target.value) })}>
            {[...new Set([5, 10, 15, 20, 30, settings.mcpEagerTools || 15])].sort((left, right) => left - right).map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <div className="grid gap-2 text-sm text-slate-300">
          <SwitchRow checked={Boolean(settings.autoContinue)} onChange={(value) => persist({ ...settings, autoContinue: value })} label={t('Continue automatically after a countdown')} help={t('When the step limit is reached, the assistant continues by itself after the countdown, so unattended work does not stay waiting for you. Click the question to stop the countdown.')} />
          {settings.autoContinue && (
            <label className="flex items-center justify-between gap-3 pl-12">
              <span>{t('Countdown')}</span>
              <select className={selectClass} value={settings.autoContinueSeconds} onChange={(event) => persist({ ...settings, autoContinueSeconds: Number(event.target.value) })}>
                {[...new Set([5, 10, 20, 30, 60, 120, settings.autoContinueSeconds])].sort((left, right) => left - right).map((value) => <option key={value} value={value}>{t('{count} seconds', { count: value })}</option>)}
              </select>
            </label>
          )}
        </div>
      </FieldGroup>
      <FieldGroup legend={t('Notifications')} help={t('Pop-up messages you can switch on to see what happens behind the scenes. Off, the details stay in the terminal of the app.')}>
        <SwitchRow checked={Boolean(settings.noticeChannels?.mcpErrors)} onChange={(value) => persist({ ...settings, noticeChannels: { ...settings.noticeChannels, mcpErrors: value } })} label={t('Failed service calls')} help={t('A message when a call to a service (MCP) fails, for example because the assistant sent wrong parameters. The assistant sees the error and usually corrects itself.')} />
        <SwitchRow checked={Boolean(settings.noticeChannels?.mcpCalls)} onChange={(value) => persist({ ...settings, noticeChannels: { ...settings.noticeChannels, mcpCalls: value } })} label={t('Every service call')} help={t('A message for each call to a service (MCP), with its parameters. Useful for debugging; it can be a lot.')} />
      </FieldGroup>
      {error && <p className="text-sm text-rose-400">{error}</p>}
    </section>
  )
}
