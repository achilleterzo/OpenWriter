import { useEffect, useState } from 'react'
import { Bot, Camera, Check, FolderCog, Hammer, Palette, Puzzle, SlidersHorizontal, Wand2, Wrench, X, Zap, ShieldCheck } from 'lucide-react'
import { ProjectAvatar } from './ProjectIcon.jsx'
import SkillsManager from './SkillsManager.jsx'
import { ProjectQuickActions } from './QuickActionsSettings.jsx'
import AiProviderSettings from './AiProviderSettings.jsx'
import ServicesSettings from './ServicesSettings.jsx'
import { chooseProjectIcon, invalidateProjectIcon, useProjectIcon } from '../lib/projectIcons.js'
import SpellcheckLanguages from './SpellcheckLanguages.jsx'
import { EditorFontChoice } from './FontPicker.jsx'
import ParameterSlider from './ParameterSlider.jsx'
import { TEMPERATURE_MAX, TEMPERATURE_MIN, TEMPERATURE_STEP, formatTemperature, levelOf } from '../lib/temperature.js'
import { accents, setProjectEditor } from '../appearance.js'
import { formatNumber } from '../i18n/index.js'
import { samePath } from '../lib/pathCompare.js'
import { SettingsHeaderActions } from './SettingsActions.jsx'
import SettingsShell from './SettingsShell.jsx'
import { t } from '../i18n/index.js'
import { generalWebIsolation, resolveWebIsolation } from '../lib/webIsolation.js'
import { getPreference } from '../lib/preferences.js'
import Switch from './Switch.jsx'
import { ToolLoopFields, FieldGroup, SwitchRow, ToolSwitches, WebIsolationFields } from './AssistantToolsFields.jsx'
import { resolveToolLoop, toolLoopChoice } from '../lib/toolLoop.js'

const electronAPI = window.electronAPI
const languages = ['Italiano', 'English', 'Español', 'Français', 'Deutsch', 'Português']
// Il nome della cartella del progetto: da `settings.path` (la cartella .ow dentro il progetto) o, se si conosce, dal percorso del progetto.
const folderOf = (settings, projectPath) => {
  const source = projectPath || settings?.project || ''
  return String(source).split(/[\\/]/).filter(Boolean).at(-1) || ''
}
const fieldClass = 'mt-2 w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-2.5 text-slate-100 outline-none placeholder:text-slate-500 focus:border-accent-400'

// Dove stanno i dati del progetto: nella sua `.ow` o nei dati dell'app. Lo spostamento avviene subito, senza «Salva».
function DataLocation({ info, onMoved, onError }) {
  const [busy, setBusy] = useState(false)
  async function change(external) {
    setBusy(true)
    onError('')
    try {
      onMoved(await electronAPI.setProjectDataLocation(info.project, external))
    } catch (reason) {
      onError(reason.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex items-start gap-3 text-sm text-slate-300">
      <Switch checked={info.external === true} disabled={busy} onChange={change} />
      <span>{t('Keep the project data outside the folder')}
        <span className="block text-xs text-slate-500">{t('Moves settings, conversations, notes and history from .ow to the OpenWriter data folder, so nothing is left in the project. They no longer travel with the folder: move or rename it from OpenWriter to keep them.')}</span>
        <span className="block break-all text-xs text-slate-500">{info.path}</span>
      </span>
    </div>
  )
}

// Dove sta il progetto sul disco: il percorso, e lo spostamento in un'altra cartella (la `.ow` si porta dietro tutto).
function ProjectLocation({ directory, onMove, onError }) {
  const [busy, setBusy] = useState(false)
  if (!directory) return null

  async function move() {
    setBusy(true)
    try { await onMove(directory) } catch (reason) { onError(reason.message) } finally { setBusy(false) }
  }

  return (
    <div className="text-sm text-slate-300">
      {t('Location')}
      <div className="mt-2 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-300" title={directory}>{directory}</code>
        <button type="button" disabled={busy} className="shrink-0 rounded-md bg-slate-700 px-3 py-2 text-xs font-medium text-slate-100 transition hover:bg-slate-600 disabled:opacity-50" onClick={move}>{t('Move…')}</button>
      </div>
    </div>
  )
}

// Icona del progetto: l'anteprima stessa è il pulsante per scegliere un'immagine (png, jpg, svg…), ridimensionata e tenuta nella `.ow`.
// Senza immagine si vede l'avatar generato dal nome. Compare nell'elenco dei progetti e nell'albero dei file.
function ProjectIconField({ directory, name, onChanged, onError }) {
  const icon = useProjectIcon(directory)
  const [busy, setBusy] = useState(false)
  if (!directory) return null

  async function choose() {
    setBusy(true)
    try {
      if (await chooseProjectIcon(directory, { unreadable: t('The image could not be read') })) onChanged?.()
    } catch (reason) {
      onError(reason.message)
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    try {
      await electronAPI.removeProjectIcon(directory)
      invalidateProjectIcon(directory)
      onChanged?.()
    } catch (reason) {
      onError(reason.message)
    }
  }

  const label = name || directory.split(/[\\/]/).filter(Boolean).at(-1) || directory
  return (
    <div className="group relative shrink-0">
      <button type="button" disabled={busy} aria-label={t('Choose the project icon')} title={t('Choose the project icon')} className="relative block rounded-full outline-none ring-accent-400 transition focus-visible:ring-2 disabled:opacity-60" onClick={choose}>
        <ProjectAvatar directory={directory} name={label} active size={72} />
        <span className="absolute inset-0 flex items-center justify-center rounded-full bg-slate-950/60 text-slate-50 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100"><Camera size={20} /></span>
      </button>
      {icon && <button type="button" aria-label={t('Remove the image')} title={t('Remove the image')} className="absolute -right-1 -top-1 rounded-full border border-slate-700 bg-slate-900 p-1 text-slate-400 opacity-0 transition hover:text-slate-50 group-hover:opacity-100 focus:opacity-100" onClick={remove}><X size={11} /></button>}
    </div>
  )
}

const sections = [
  { id: 'general', label: t('General'), icon: SlidersHorizontal },
  { id: 'appearance', label: t('Appearance'), icon: Palette },
  { id: 'ai', label: 'AI', icon: Bot },
  { id: 'tools', label: t('Tools'), icon: Hammer },
  { id: 'actions', label: t('Quick actions'), icon: Zap },
  { id: 'skills', label: t('Skills'), icon: Wand2 },
  { id: 'services', label: t('Services'), icon: Puzzle },
  { id: 'permissions', label: t('Permissions'), icon: ShieldCheck },
  { id: 'advanced', label: t('Advanced'), icon: Wrench },
]

// Le impostazioni di un progetto (anche non aperto, o un sotto-progetto) in una finestra con le stesse schede di quella generale: il contesto e le scelte
// che valgono solo per questo progetto. `path`: la cartella del progetto; `title`: il suo nome; `label`: la riga sopra il titolo.
export default function ProjectSettings({ path: projectPath, title = '', label = '', onClose, onChanged, onEditContext, onMove }) {
  const project = projectPath
  const [section, setSection] = useState('general')
  const [form, setForm] = useState(null)
  const [spellcheck, setSpellcheck] = useState({ available: [], global: [] })
  // Livello della temperatura generale del provider attivo: è quello che il progetto eredita finché non ne sceglie uno.
  const [generalTemperature, setGeneralTemperature] = useState('')
  // Strumenti accesi nelle impostazioni generali: il progetto li eredita finché non ne cambia uno.
  const [generalTools, setGeneralTools] = useState({})
  // Le impostazioni generali dei passaggi con gli strumenti, che il progetto eredita allo stesso modo.
  const [generalLoop, setGeneralLoop] = useState({})
  const generalApprove = getPreference('openwriter.autoApprove') === 'on'
  const generalIsolation = generalWebIsolation()
  const [info, setInfo] = useState({ available: false })
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    electronAPI.getSpellcheck().then(setSpellcheck)
    electronAPI.ai.getSettings().then((ai) => { setGeneralTools(ai.tools || {}); setGeneralLoop(ai); setGeneralTemperature(levelOf(ai.provider, ai.providers?.[ai.provider]?.temperature)) }).catch(() => {})
  }, [])

  useEffect(() => {
    if (!project) { setInfo({ available: false }); setForm(null); return }
    // Con `projectPath` si modificano le impostazioni di quel progetto (anche non aperto); altrimenti quelle del progetto aperto.
    ;electronAPI.getProjectSettingsFor(projectPath).then((settings) => {
      setInfo(settings)
      // Senza un nome scelto, il campo parte dal nome della cartella (che resta il nome finché non lo si cambia).
      setForm({ name: settings.name || folderOf(settings, projectPath), language: settings.ai.language, documentLanguage: settings.ai.documentLanguage || '', temperature: settings.ai.temperature ?? '', autoApprove: settings.ai.autoApprove || '', webIsolation: settings.ai.webIsolation || '', toolReasoning: settings.ai.toolReasoning || '', maxToolSteps: settings.ai.maxToolSteps || '', autoContinue: settings.ai.autoContinue || '', autoContinueSeconds: settings.ai.autoContinueSeconds || '', tools: settings.ai.tools || {}, context: settings.ai.context, autoVersions: settings.options.autoVersions, searchIndex: settings.options.searchIndex !== false, sharedKnowledge: settings.options.sharedKnowledge !== false, inherit: settings.inherit === true, spellcheck: settings.spellcheck.languages, editor: settings.editor })
    }).catch((reason) => setError(reason.message))
  }, [project, projectPath, reloadToken])

  // Se è il progetto aperto, font e accento scelti si vedono subito (anteprima); chiudendo senza salvare tornano quelli salvati.
  const [isOpenProject, setIsOpenProject] = useState(false)
  useEffect(() => {
    electronAPI.getProject().then((open) => setIsOpenProject(Boolean(open && samePath(projectPath, String(open))))).catch(() => {})
  }, [projectPath])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- conta solo `form.editor`: gli altri campi del modulo non cambiano l'anteprima
  useEffect(() => { if (isOpenProject && form) setProjectEditor(form.editor) }, [isOpenProject, form?.editor])
  useEffect(() => () => {
    if (isOpenProject) electronAPI.getProjectSettings().then((saved) => setProjectEditor(saved.available ? saved.editor : null)).catch(() => {})
  }, [isOpenProject])

  // Gli interruttori mostrano lo stato efficace (scelta del progetto, altrimenti quella generale). Tornare al valore generale toglie la scelta: il progetto riprende a ereditare.
  const toolOn = (key) => (typeof form.tools[key] === 'boolean' ? form.tools[key] : Boolean(generalTools[key]))
  const setTool = (key, value) => {
    const next = { ...form.tools }
    if (value === Boolean(generalTools[key])) delete next[key]
    else next[key] = value
    update({ tools: next })
  }
  const approveOn = form?.autoApprove ? form.autoApprove === 'on' : generalApprove
  const isolationOn = resolveWebIsolation(form?.webIsolation, generalIsolation)

  function update(changes) {
    setForm((current) => ({ ...current, ...changes }))
  }

  async function save() {
    try {
      // Il nome uguale a quello della cartella non si salva: il progetto continua a seguire la cartella (se la si rinomina o sposta).
      const payload = ({ name: form.name.trim() === folderOf(info, projectPath) ? '' : form.name, ai: { context: form.context, language: form.language, documentLanguage: form.documentLanguage, temperature: form.temperature, autoApprove: form.autoApprove, webIsolation: form.webIsolation, toolReasoning: form.toolReasoning, maxToolSteps: form.maxToolSteps, autoContinue: form.autoContinue, autoContinueSeconds: form.autoContinueSeconds, tools: form.tools }, options: { autoVersions: form.autoVersions, searchIndex: form.searchIndex, sharedKnowledge: form.sharedKnowledge }, ...(info.parent ? { inherit: form.inherit } : {}), spellcheck: { languages: form.spellcheck }, editor: form.editor })
      const result = await electronAPI.saveProjectSettingsFor(projectPath, payload)
      // Se è il progetto aperto, il carattere cambia subito.
      const open = await electronAPI.getProject()
      if (!projectPath || (open && samePath(projectPath, String(open)))) setProjectEditor(result.editor)
      onChanged?.()
      // Salvato: la finestra si chiude. Con un errore resta aperta e lo mostra.
      onClose?.()
    } catch (reason) {
      setError(reason.message)
    }
  }

  const contextLength = formatNumber(form?.context.length ?? 0)
  const contextLimit = formatNumber(20000)

  if (!form) {
    return (
      <SettingsShell sections={sections} section={section} onSection={setSection} onClose={onClose} layer="z-50" eyebrow={label || t('Project settings')} eyebrowIcon={FolderCog} subtitle={title || info.name || folderOf(info, projectPath)} backLabel={t('Close')}>
        {error && <p className="text-sm text-rose-400">{error}</p>}
      </SettingsShell>
    )
  }

  const saveActions = (
    <>
      {error && <span className="min-w-0 truncate text-sm text-rose-400" title={error}>{error}</span>}
      <button type="button" className="shrink-0 rounded-md bg-accent-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-accent-500" onClick={save}>{t('Save settings')}</button>
    </>
  )

  return (
    <SettingsShell sections={sections} section={section} onSection={setSection} onClose={onClose} layer="z-50" eyebrow={label || t('Project settings')} eyebrowIcon={FolderCog} subtitle={title || info.name || folderOf(info, projectPath)} backLabel={t('Close')}>
      <SettingsHeaderActions>{saveActions}</SettingsHeaderActions>
      {section === 'general' && (
        <div className="grid grid-cols-1 gap-5">
        <div className="flex items-center gap-4">
          <ProjectIconField directory={projectPath || (typeof project === 'string' ? project : '')} name={form.name} onChanged={onChanged} onError={setError} />
          <label className="min-w-0 flex-1 text-sm text-slate-300">{t('Project name')}<span className="mt-2 flex items-stretch rounded-md border border-slate-700 bg-slate-800 focus-within:border-accent-400">
              <span aria-hidden="true" className="flex select-none items-center border-r border-slate-700 px-3 text-slate-500">@</span>
              <input value={form.name} maxLength={200} className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-slate-100 outline-none placeholder:text-slate-500" placeholder={t('Optional')} onChange={(event) => update({ name: event.target.value.replace(/^@+/, '') })} />
            </span>
          </label>
        </div>

        {onMove && <ProjectLocation directory={projectPath || (typeof project === 'string' ? project : '')} onMove={onMove} onError={setError} />}

        {info.parent && (
          <label className="flex items-start gap-3 text-sm text-slate-300">
            <Switch checked={Boolean(form.inherit)} onChange={(value) => update({ inherit: value })} />
            <span>{t('Inherit the context of the parent project “{name}”', { name: info.parent.name })}
              <span className="mt-1 block text-xs text-slate-500">{t('The assistant also receives the parent project\'s instructions, followed by this project\'s, which take precedence. When this project is worked on from the parent, it always inherits unless you turn this off.')}</span>
            </span>
          </label>
        )}

        <label className="text-sm text-slate-300">{t('Context for the AI')}<textarea
            value={form.context}
            rows={9}
            className={`${fieldClass} resize-y font-mono text-sm leading-6`}
            placeholder={t('Audience, tone, glossary, style rules…\nThe assistant reads it in every conversation.')}
            onChange={(event) => update({ context: event.target.value })}
          />
          <span className="mt-1 block text-xs text-slate-500">{t('Saved in .ow/context.md, so you can also edit it by hand. {contextLength} / {contextLimit} characters.', { contextLength, contextLimit })}</span>
        </label>
        {onEditContext && info.path && (
          <div className="-mt-3 flex items-center gap-3">
            <button type="button" className="rounded-md bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:bg-slate-600" onClick={() => onEditContext(`${info.path.replace(/[\\/]+$/, '')}/context.md`)}>{t('Edit in the editor')}</button>
            <span className="text-xs text-slate-500">{t('Opens .ow/context.md as a document. Unsaved changes in this form are not carried over.')}</span>
          </div>
        )}

        <label className="text-sm text-slate-300">{t('Language of the documents in this project')}<select className={fieldClass} value={form.documentLanguage} onChange={(event) => update({ documentLanguage: event.target.value })}>
            <option value="">{t('Same as the reply language')}</option>
            {[...new Set([...languages, form.documentLanguage].filter(Boolean))].map((language) => <option key={language} value={language}>{language}</option>)}
          </select>
          <span className="mt-1 block text-xs text-slate-500">{t('The assistant replies to you in the reply language, but writes rewrites, corrections, new files and proposed replacements in the language of the documents.')}</span>
        </label>

        <div className="grid gap-2 text-sm text-slate-300">
          <span>{t('Spell checker languages in this project')}</span>
          <SpellcheckLanguages
            available={spellcheck.available}
            value={form.spellcheck}
            emptyHint={t('Default: {value}', { value: spellcheck.global.join(', ') || t('None') })}
            onChange={(languages) => update({ spellcheck: languages })}
          />
          <span className="text-xs text-slate-500">{t('If you choose none, the ones from the general settings apply.')}</span>
        </div>
        </div>
      )}
      {section === 'advanced' && (
        <div className="grid grid-cols-1 gap-5">
        {info.project && <DataLocation info={info} onError={setError} onMoved={(saved) => { setInfo(saved); onChanged?.() }} />}

        <label className="flex items-start gap-3 text-sm text-slate-300">
          <Switch checked={form.autoVersions} onChange={(value) => update({ autoVersions: value })} />
          <span>{t('Save a version on every save')}<span className="block text-xs text-slate-500">{t('If the text changed. At most 100 versions are kept per document; the oldest automatic ones are discarded first.')}</span>
          </span>
        </label>

        <SearchIndex directory={projectPath || ''} enabled={form.searchIndex} saved={info.options?.searchIndex !== false} onToggle={(value) => update({ searchIndex: value })} shared={form.sharedKnowledge !== false} savedShared={info.options?.sharedKnowledge !== false} onToggleShared={(value) => update({ sharedKnowledge: value })} onError={setError} />

        <ShareSetup target={projectPath || null} onImported={() => { onChanged?.(); setReloadToken((value) => value + 1) }} />

        <CopyContext target={projectPath || null} onCopied={() => { onChanged?.(); setReloadToken((value) => value + 1) }} />
        </div>
      )}
      {section === 'appearance' && (
        <div className="grid grid-cols-1 gap-5">
        <div className="grid gap-2 text-sm text-slate-300">
          <span>{t('Editor font in this project')}</span>
          <EditorFontChoice allowDefault font={form.editor.font} fontFamily={form.editor.fontFamily} onChange={(editor) => update({ editor: { ...form.editor, ...editor } })} />
          <span className="text-xs text-slate-500">{t('Replaces the general font in this project.')}</span>
        </div>
        <div className="grid gap-2 text-sm text-slate-300">
          <span>{t('Accent color in this project')}</span>
          <div role="radiogroup" aria-label={t('Accent color in this project')} className="flex flex-wrap items-center gap-3">
            <button type="button" role="radio" aria-checked={!form.editor.accent} className={`rounded-md px-3 py-1.5 text-xs transition ${!form.editor.accent ? 'bg-accent-500/15 font-medium text-accent-400' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-50'}`} onClick={() => update({ editor: { ...form.editor, accent: '' } })}>{t('Default (general settings)')}</button>
            {accents.map((accent) => (
              <button
                key={accent.value}
                type="button"
                role="radio"
                aria-checked={form.editor.accent === accent.value}
                aria-label={accent.label}
                title={accent.label}
                style={{ backgroundColor: accent.swatch }}
                className={`flex h-8 w-8 items-center justify-center rounded-full text-white ring-offset-2 ring-offset-slate-950 transition ${form.editor.accent === accent.value ? 'ring-2 ring-slate-300' : 'hover:scale-110'}`}
                onClick={() => update({ editor: { ...form.editor, accent: accent.value } })}
              >
                {form.editor.accent === accent.value && <Check size={16} />}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500">{t('Replaces the general accent color while this project is open.')}</span>
        </div>
        </div>
      )}
      {section === 'ai' && (
        <div className="grid grid-cols-1 gap-5">
        <AiProviderSettings project={{ directory: projectPath, choice: info.ai.model, onChoice: (choice) => { setInfo((current) => ({ ...current, ai: { ...current.ai, model: choice } })); onChanged?.() } }} />

        <label className="text-sm text-slate-300">{t('AI reply language in this project')}<select className={fieldClass} value={form.language} onChange={(event) => update({ language: event.target.value })}>
            <option value="">{t('Default (AI settings)')}</option>
            {[...new Set([...languages, form.language].filter(Boolean))].map((language) => <option key={language} value={language}>{language}</option>)}
          </select>
        </label>

        <ParameterSlider id="project-temperature" label={t('Temperature in this project')} value={form.temperature} inherited={generalTemperature} onChange={(value) => update({ temperature: value })} min={TEMPERATURE_MIN} max={TEMPERATURE_MAX} step={TEMPERATURE_STEP} format={formatTemperature} />

        </div>
      )}
      {section === 'tools' && (
        <div className="grid grid-cols-1 gap-5">
        <FieldGroup legend={t('Tools')} help={t('Each switch starts from the general settings (Settings → Tools); changing it applies to this project only.')}>
          <ToolSwitches isOn={toolOn} onChange={setTool} />
        </FieldGroup>
        </div>
      )}
      {section === 'permissions' && (
        <div className="grid grid-cols-1 gap-5">
        <FieldGroup legend={t('Web isolation')}>
          <WebIsolationFields
            inProject
            checked={isolationOn}
            onChange={(value) => update({ webIsolation: value === generalIsolation ? '' : value ? 'on' : 'off' })}
            label={t('Browse in a separate session in this project')}
            help={t('The assistant and external agents (MCP) browse in a separate, empty session, without your cookies, sign-ins or saved passwords. Off: they browse with your browser\'s session, including the sites where you are signed in. Applies to the tabs they open from now on.')}
          />
        </FieldGroup>
        <FieldGroup legend={t('Edits and steps')} help={t('Each choice starts from the general settings (Settings → Permissions); changing it applies to this project only.')}>
          <SwitchRow checked={approveOn} onChange={(value) => update({ autoApprove: value === generalApprove ? '' : value ? 'on' : 'off' })} label={t('Approve the assistant\'s edits for me')} help={t('“Approve for me”: when the work is done the assistant\'s edits are accepted and saved, and the documents it opened are closed again. The previous version stays in the history. Calls to services that may change things are also made without asking, except for services set to ask before every call.')} />
          <ToolLoopFields values={resolveToolLoop(generalLoop, form)} onChange={(key, value) => update({ [key]: toolLoopChoice(generalLoop, key, value) })} />
        </FieldGroup>
        </div>
      )}
      {section === 'actions' && (
        <div className="grid grid-cols-1 gap-5">
        <div className="grid gap-2 text-sm text-slate-300">
          <span>{t('Quick actions')}</span>
          <ProjectQuickActions project={project} projectPath={projectPath} plain onChanged={onChanged} />
        </div>
        </div>
      )}
      {section === 'skills' && (
        <div className="grid grid-cols-1 gap-5">
        <div className="grid gap-2 text-sm text-slate-300">
          <span>{t('Writing skills')}<span className="mt-1 block text-xs text-slate-500">{t('Tick the skills that the assistant applies by default in every conversation of this project; in the chat you can add or remove them for a single conversation. Project skills are saved in .ow/skills.')}</span></span>
          <SkillsManager scope="project" projectPath={projectPath} onChanged={onChanged} />
        </div>
        </div>
      )}
      {section === 'services' && <ServicesSettings project={project} />}
    </SettingsShell>
  )
}

// Indice di ricerca per rilevanza (vedi knowledge-index.cjs): una copia derivata dai file, fuori dal progetto. Si accende e spegne per progetto
// (options.searchIndex in .ow/project.json); qui si vede quanto è aggiornato e lo si ricostruisce dai file.
function SearchIndex({ directory, enabled, saved, onToggle, shared, savedShared, onToggleShared, onError }) {
  const [status, setStatus] = useState(null)
  const [meaning, setMeaning] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    let cancelled = false
    const load = () => {
      electronAPI.getKnowledgeStatus(directory || undefined).then((value) => { if (!cancelled) setStatus(value) }).catch(() => {})
      electronAPI.getSemanticStatus?.(directory || undefined).then((value) => { if (!cancelled) setMeaning(value) }).catch(() => {})
    }
    load()
    // Subito dopo l'apertura la prima scansione è ancora in corso: il conteggio si aggiorna da solo.
    const timer = setInterval(load, 4000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [directory, saved])

  async function rebuild() {
    setBusy(true)
    setMessage('')
    try {
      setStatus(await electronAPI.rebuildKnowledge(directory || undefined))
      setMessage(t('Index rebuilt'))
    } catch (reason) {
      onError(reason.message)
    } finally {
      setBusy(false)
    }
  }

  let summary = ''
  if (status && !status.available) summary = t('The search index is not available on this system')
  else if (status && !status.enabled) summary = t('The index is turned off for this project')
  else if (status && !status.files) summary = t('Nothing indexed yet')
  else if (status) summary = t('{files} documents, {chunks} passages, updated {date}', { files: formatNumber(status.files), chunks: formatNumber(status.chunks), date: status.updatedAt ? new Date(status.updatedAt).toLocaleString() : '-' })

  return (
    <div className="grid gap-2 rounded-lg border border-slate-800 p-3 text-sm text-slate-300">
      <label className="flex items-start gap-3">
        <Switch checked={enabled} onChange={(value) => onToggle(value)} />
        <span>{t('Search index for the assistant')}<span className="block text-xs text-slate-500">{t('Lets the assistant and agents search the documents. It is a copy of the files, rebuilt whenever needed.')}</span>
        </span>
      </label>
      {summary && <span className="text-xs text-slate-400">{summary}</span>}
      {enabled && (
        <label className="flex items-start gap-3 border-t border-slate-800 pt-2">
          <Switch checked={shared} onChange={(value) => onToggleShared(value)} />
          <span>{t('Share with the other projects')}<span className="block text-xs text-slate-500">{t('Shares the information of this project globally. Exclude it from sharing for relevance or confidentiality.')}</span>
          </span>
        </label>
      )}
      {enabled && <SemanticStatus status={meaning} />}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !status?.available || !saved} className="rounded-md bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:bg-slate-600 disabled:opacity-50" onClick={rebuild}>{busy ? t('Rebuilding…') : t('Rebuild the index')}</button>
        {(enabled !== saved || shared !== savedShared) && <span className="text-xs text-slate-500">{t('Save the settings to apply the change.')}</span>}
        {message && <span className="text-xs text-emerald-400">{message}</span>}
      </div>
    </div>
  )
}

// Ricerca per significato: non si decide qui ma in Impostazioni → Modelli locali (un modello, un dispositivo, valgono per tutti i progetti). Qui si vede solo come
// sta andando per questo progetto: ogni progetto con l'indice acceso ha i suoi vettori.
function SemanticStatus({ status }) {
  if (!status) return null
  let line
  if (status.allowed === false) line = <span className="text-amber-400">{t('Turned off in Settings → Local models.')}</span>
  else if (!status.activeDevice) line = <span className="text-slate-400">{t('Search by meaning: model not installed (Settings → Local models).')}</span>
  else {
    const progress = status.progress
    line = (
      <span className="text-slate-400">
        {t('Search by meaning: active ({device})', { device: status.activeDevice === 'gpu' ? t('Graphics card') : 'CPU' })}
        {progress && !progress.error ? ` · ${t('Passages understood: {done} of {total}', { done: formatNumber(progress.embedded), total: formatNumber(progress.total) })}` : ''}
        {status.gpu?.failure ? <span className="block text-rose-400">{t('Graphics card failed ({error}): the CPU is in use.', { error: status.gpu.failure })}</span> : null}
      </span>
    )
  }
  return <div className="border-t border-slate-800 pt-2 text-xs">{line}</div>
}

// Esporta la configurazione del progetto (contesto, skill, impostazioni) in un file e la importa da uno: per passare ad altri un modo standard di lavorare.
// L'importazione segue la copia del contesto: il contesto sostituisce o si aggiunge, i file e le skill già presenti restano (a meno di "sostituisci").
function ShareSetup({ target, onImported }) {
  const [directory, setDirectory] = useState(target)
  const [pending, setPending] = useState(null)
  const [mode, setMode] = useState('replace')
  const [overwrite, setOverwrite] = useState(false)
  const [applySettings, setApplySettings] = useState(true)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (target) setDirectory(target)
    else electronAPI.getProject().then(setDirectory).catch(() => {})
  }, [target])

  async function run(action) {
    setBusy(true)
    setMessage('')
    setError('')
    try { await action() } catch (reason) { setError(reason.message) } finally { setBusy(false) }
  }

  const exportSetup = () => run(async () => {
    const result = await electronAPI.exportProjectSetup(directory)
    if (result) setMessage(t('Setup exported: {name}', { name: result.path.split(/[\\/]/).pop() }))
  })

  const chooseSetup = () => run(async () => {
    const chosen = await electronAPI.chooseProjectSetup()
    if (chosen) setPending(chosen)
  })

  const applySetup = () => run(async () => {
    const result = await electronAPI.applyProjectSetup({ id: pending.id, directory, mode, overwrite, applySettings })
    setPending(null)
    setMessage(t('Setup imported: {written} files written, {skipped} left as they were', { written: result.written, skipped: result.skipped }))
    onImported?.()
  })

  if (!directory) return null

  return (
    <div className="grid gap-2 rounded-lg border border-slate-800 p-3 text-sm text-slate-300">
      <span>{t('Share the project setup')}</span>
      <span className="text-xs text-slate-500">{t('Exports the context, the other instruction files, the project skills and the settings (languages, spell checker, editor font, default skills) to a single file you can give to others. History, conversations, notes, memory, links and references are never included.')}</span>
      {!pending && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={busy} className="rounded-md bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:bg-slate-600 disabled:opacity-50" onClick={exportSetup}>{t('Export setup…')}</button>
          <button type="button" disabled={busy} className="rounded-md bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:bg-slate-600 disabled:opacity-50" onClick={chooseSetup}>{t('Import setup…')}</button>
        </div>
      )}
      {pending && (
        <div className="grid gap-2 rounded-md border border-slate-700 bg-slate-900/60 p-3">
          <span className="text-xs text-slate-400">{pending.fileName}{pending.app ? ` · ${pending.app}` : ''}</span>
          <ul className="list-disc pl-5 text-xs text-slate-400">
            <li>{t('Context: {count} characters', { count: pending.contextCharacters })}</li>
            <li>{t('Instruction files: {names}', { names: pending.instructionFiles.join(', ') || t('None') })}</li>
            <li>{t('Skills: {names}', { names: pending.skills.join(', ') || t('None') })}</li>
          </ul>
          <div className="flex flex-wrap gap-4 text-xs text-slate-400">
            <label className="flex items-center gap-1.5"><input type="radio" name="setup-mode" className="accent-accent-500" checked={mode === 'replace'} onChange={() => setMode('replace')} /> {t('Replace the current context')}</label>
            <label className="flex items-center gap-1.5"><input type="radio" name="setup-mode" className="accent-accent-500" checked={mode === 'append'} onChange={() => setMode('append')} /> {t('Add after the current context')}</label>
          </div>
          <label className="flex items-center gap-1.5 text-xs text-slate-400"><Switch checked={applySettings} onChange={(value) => setApplySettings(value)} className="!mt-0" /> {t('Also apply the settings (languages, spell checker, editor font, default skills)')}</label>
          <label className="flex items-center gap-1.5 text-xs text-slate-400"><Switch checked={overwrite} onChange={(value) => setOverwrite(value)} className="!mt-0" /> {t('Replace instruction files and skills that already exist')}</label>
          <div className="flex items-center gap-3">
            <button type="button" disabled={busy} className="rounded-md bg-accent-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-accent-500 disabled:opacity-50" onClick={applySetup}>{t('Import')}</button>
            <button type="button" disabled={busy} className="rounded-md px-3 py-1.5 text-xs text-slate-400 transition hover:bg-slate-800 hover:text-slate-50" onClick={() => setPending(null)}>{t('Cancel')}</button>
          </div>
        </div>
      )}
      {message && <span className="text-xs text-emerald-400">{message}</span>}
      {error && <span className="text-xs text-rose-400">{error}</span>}
    </div>
  )
}

// Copia il contesto per l'assistente da un altro progetto dell'elenco a questo.
function CopyContext({ target, onCopied }) {
  const [projects, setProjects] = useState([])
  const [current, setCurrent] = useState(null)
  const [from, setFrom] = useState('')
  const [mode, setMode] = useState('replace')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([electronAPI.listProjects(), electronAPI.getProject()]).then(([list, open]) => { setProjects(list.filter((item) => !item.missing)); setCurrent(target || open) }).catch(() => {})
  }, [target])

  const sources = projects.filter((item) => current && !samePath(item.path, current))

  async function copy() {
    setMessage('')
    setError('')
    try {
      const result = await electronAPI.copyProjectContext({ from, to: current, mode })
      setMessage(t('Context copied ({count} characters)', { count: result.characters }))
      onCopied?.()
    } catch (reason) {
      setError(reason.message)
    }
  }

  if (!sources.length) return null

  return (
    <div className="grid gap-2 rounded-lg border border-slate-800 p-3 text-sm text-slate-300">
      <span>{t('Copy the context from another project')}</span>
      <select className={fieldClass.replace('mt-2 ', '')} value={from} onChange={(event) => { setFrom(event.target.value); setMessage('') }}>
        <option value="">{t('Choose a project…')}</option>
        {sources.map((item) => <option key={item.path} value={item.path}>{item.name}</option>)}
      </select>
      <div className="flex flex-wrap gap-4 text-xs text-slate-400">
        <label className="flex items-center gap-1.5"><input type="radio" name="copy-mode" className="accent-accent-500" checked={mode === 'replace'} onChange={() => setMode('replace')} /> {t('Replace the current context')}</label>
        <label className="flex items-center gap-1.5"><input type="radio" name="copy-mode" className="accent-accent-500" checked={mode === 'append'} onChange={() => setMode('append')} /> {t('Add after the current context')}</label>
      </div>
      <div className="flex items-center gap-3">
        <button type="button" disabled={!from} className="rounded-md bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:bg-slate-600 disabled:opacity-50" onClick={copy}>{t('Copy context')}</button>
        {message && <span className="text-xs text-emerald-400">{message}</span>}
        {error && <span className="text-xs text-rose-400">{error}</span>}
      </div>
      <span className="text-xs text-slate-500">{t('Copies context.md, the other instruction files and the skills of .ow that do not exist yet in this project.')}</span>
    </div>
  )
}
