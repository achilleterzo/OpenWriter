import { useState } from 'react'
import { t } from '../i18n/index.js'
import { toolOptions } from '../lib/toolOptions.js'
import { readAgentTabAccess } from '../lib/agentTabAccess.js'
import AgentTabAccessDialog from './AgentTabAccessDialog.jsx'
import Switch from './Switch.jsx'

// Parti in comune delle schede Strumenti e Permessi: quella generale (AssistantToolsSettings.jsx) e quella di un progetto (ProjectSettings.jsx) mostrano gli stessi gruppi
// con gli stessi testi; cambia solo da dove vengono i valori e dove vanno (le impostazioni AI e le preferenze, o il modulo del progetto che si salva con "Salva").

export const rowClass = 'flex items-start gap-3 text-sm text-slate-300'
export const selectClass = 'rounded-md border border-slate-700 bg-slate-800 px-2 py-1.5 text-slate-100 outline-none focus:border-accent-400'

// Un gruppo con il suo titolo e, se c'è, una riga di spiegazione; le voci dopo la prima sono separate da una riga.
export function FieldGroup({ legend, help, children }) {
  return (
    <fieldset className="grid gap-3 rounded-lg border border-slate-800 p-4">
      <legend className="px-1 text-sm font-medium text-slate-200">{legend}</legend>
      {help && <p className="text-xs text-slate-500">{help}</p>}
      <div className="grid divide-y divide-slate-800 [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">{children}</div>
    </fieldset>
  )
}

// Un interruttore con la sua etichetta e la spiegazione sotto.
export function SwitchRow({ checked, onChange, label, help }) {
  return (
    <label className={rowClass}>
      <Switch checked={checked} onChange={onChange} />
      <span>{label}{help && <span className="block text-xs text-slate-500">{help}</span>}</span>
    </label>
  )
}

// Un interruttore per gruppo di strumenti (toolOptions.js). `isOn(key)` dà lo stato mostrato, `onChange(key, value)` lo cambia.
export function ToolSwitches({ isOn, onChange }) {
  return (
    <div className="grid gap-3">
      {toolOptions.map(({ key, label, help }) => <SwitchRow key={key} checked={isOn(key)} onChange={(value) => onChange(key, value)} label={label} help={help} />)}
    </div>
  )
}

// Interruttore dell'Isolamento web e, sotto, i permessi sulla scheda dell'utente (pagine e domini consentiti, vedi agentTabAccess.js), che valgono per tutti i
// progetti: si gestiscono nella loro finestra (AgentTabAccessDialog.jsx).
export function WebIsolationFields({ checked, onChange, label, help, inProject = false }) {
  const [access, setAccess] = useState(readAgentTabAccess)
  const [managing, setManaging] = useState(false)
  const count = access.domains.length + access.pages.length
  return (
    <>
      <SwitchRow checked={checked} onChange={onChange} label={label} help={help} />
      <div className="grid gap-2 text-sm text-slate-300">
        <span>{t('Your tab: pages and domains allowed')}<span className="block text-xs text-slate-500">{t('With Web isolation on, an external agent asks before reading or capturing the tab you have in front, unless you allowed that page or that domain. Manage them to remove one, so that you are asked again, or to allow one in advance.')}{inProject ? ` ${t('They are the same for every project.')}` : ''}</span></span>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-400">{count ? t('{domains} domains, {pages} pages', { domains: access.domains.length, pages: access.pages.length }) : t('None: the agent asks every time.')}</span>
          <button type="button" className="rounded-md bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:bg-slate-600" onClick={() => setManaging(true)}>{t('Manage…')}</button>
        </div>
        {managing && <AgentTabAccessDialog onClose={() => setManaging(false)} onChange={setAccess} />}
      </div>
    </>
  )
}
