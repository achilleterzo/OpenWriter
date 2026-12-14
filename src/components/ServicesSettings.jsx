import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Pencil, Plus, RefreshCw, Search, ShieldCheck, Trash2, X } from 'lucide-react'
import Switch from './Switch.jsx'
import { useDialogs } from './Dialogs.jsx'
import { t } from '../i18n/index.js'

const electronAPI = window.electronAPI

const field = 'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent-500'
const smallButton = 'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-slate-300 transition hover:bg-slate-800 hover:text-slate-50 disabled:opacity-50'

// Righe nome/valore per le credenziali. Un valore già salvato non si rimostra: lasciarlo vuoto lo conserva.
const toRows = (names) => (names || []).map((name) => ({ name, value: '', saved: true }))

function ServerForm({ server, directory, secureStorage, onCancel, onSaved }) {
  const [name, setName] = useState(server?.name || '')
  const [type, setType] = useState(server?.type || 'stdio')
  const [command, setCommand] = useState(server?.command || '')
  const [args, setArgs] = useState((server?.args || []).join('\n'))
  const [url, setUrl] = useState(server?.url || '')
  const [alwaysAsk, setAlwaysAsk] = useState(server?.alwaysAsk === true)
  const [env, setEnv] = useState(toRows(server?.envNames))
  const [headers, setHeaders] = useState(toRows(server?.headerNames))
  const [auth, setAuth] = useState(server?.auth === 'oauth' ? 'oauth' : 'headers')
  const [clientId, setClientId] = useState(server?.clientId || '')
  const [clientSecret, setClientSecret] = useState('')
  const [scopes, setScopes] = useState((server?.scopes || []).join('\n'))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const rows = type === 'stdio' ? env : headers
  const setRows = type === 'stdio' ? setEnv : setHeaders
  const update = (index, patch) => setRows(rows.map((row, position) => (position === index ? { ...row, ...patch } : row)))

  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const used = rows.filter((row) => row.name.trim())
      const credentials = Object.fromEntries(used.filter((row) => row.value !== '').map((row) => [row.name.trim(), row.value]))
      const saved = await electronAPI.mcp.saveServer({
        directory,
        server: {
          id: server?.id,
          name,
          type,
          command,
          args: args.split('\n').map((line) => line.trim()).filter(Boolean),
          url,
          alwaysAsk,
          enabledTools: server?.enabledTools || [],
          envNames: type === 'stdio' ? used.map((row) => row.name.trim()) : [],
          headerNames: type === 'http' && auth === 'headers' ? used.map((row) => row.name.trim()) : [],
          auth: type === 'http' && auth === 'oauth' ? 'oauth' : 'none',
          clientId,
          scopes: scopes.split('\n').map((line) => line.trim()).filter(Boolean),
        },
        credentials: type === 'stdio' ? { env: credentials } : auth === 'oauth' ? { oauth: { clientSecret } } : { headers: credentials },
      })
      onSaved(saved)
    } catch (reason) {
      setError(reason.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="grid gap-3 rounded-lg border border-slate-700 bg-slate-950/60 p-4" onSubmit={save}>
      <label className="grid gap-1 text-sm text-slate-300">{t('Name')}
        <input className={field} value={name} maxLength={60} required onChange={(event) => setName(event.target.value)} />
      </label>
      <div role="radiogroup" aria-label={t('Type')} className="flex flex-wrap gap-4 text-sm text-slate-300">
        {[['stdio', t('Program on this computer')], ['http', t('Web address')]].map(([value, label]) => (
          <label key={value} className="flex items-center gap-2"><input type="radio" name="service-type" checked={type === value} onChange={() => setType(value)} /> {label}</label>
        ))}
      </div>
      {type === 'stdio' ? (
        <>
          <label className="grid gap-1 text-sm text-slate-300">{t('Command')}
            <input className={`${field} font-mono`} value={command} required placeholder="npx" onChange={(event) => setCommand(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm text-slate-300">{t('Arguments, one per line')}
            <textarea className={`${field} font-mono`} rows={3} value={args} placeholder={'-y\n@scope/server'} onChange={(event) => setArgs(event.target.value)} />
          </label>
          <p className="flex items-start gap-2 text-xs leading-5 text-amber-300"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {t('A program runs with your permissions: add only services you trust.')}</p>
        </>
      ) : (
        <label className="grid gap-1 text-sm text-slate-300">{t('Address')}
          <input className={`${field} font-mono`} value={url} required type="url" placeholder="https://example.com/mcp" onChange={(event) => setUrl(event.target.value)} />
        </label>
      )}
      {type === 'http' && (
        <div role="radiogroup" aria-label={t('Access')} className="flex flex-wrap gap-4 text-sm text-slate-300">
          {[['headers', t('Fixed headers (a token or a key)')], ['oauth', t('OAuth sign-in')]].map(([value, label]) => (
            <label key={value} className="flex items-center gap-2"><input type="radio" name="service-auth" checked={auth === value} onChange={() => setAuth(value)} /> {label}</label>
          ))}
        </div>
      )}
      {type === 'http' && auth === 'oauth' && (
        <div className="grid gap-3">
          <p className="text-xs leading-5 text-slate-500">{t('Create an OAuth client of type “Desktop app” with the service provider (for Google, in the Cloud console, enabling the APIs of the service) and paste its ID and secret here: the service does not register clients by itself. Then use “Sign in” on the service card.')}</p>
          <label className="grid gap-1 text-sm text-slate-300">{t('Client ID')}
            <input className={`${field} font-mono`} value={clientId} required autoComplete="off" onChange={(event) => setClientId(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm text-slate-300">{t('Client secret')}
            <input className={`${field} font-mono`} type="password" autoComplete="off" value={clientSecret} placeholder={server?.hasClientSecret ? t('Saved: leave empty to keep it') : ''} disabled={!secureStorage} onChange={(event) => setClientSecret(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm text-slate-300">{t('Scopes, one per line')}
            <textarea className={`${field} font-mono`} rows={3} value={scopes} placeholder="https://www.googleapis.com/auth/documents.readonly" onChange={(event) => setScopes(event.target.value)} />
          </label>
          <p className="text-xs leading-5 text-slate-500">{t('Start with read-only scopes: what you grant here is what the service can do for the assistant.')}</p>
        </div>
      )}
      {!(type === 'http' && auth === 'oauth') && <fieldset className="grid gap-2">
        <legend className="text-sm text-slate-300">{type === 'stdio' ? t('Environment variables') : t('Headers')}</legend>
        <p className="text-xs leading-5 text-slate-500">{secureStorage ? t('Values are stored encrypted on this computer, never in the project.') : t('Secure credential storage is not available on this system')}</p>
        {rows.map((row, index) => (
          <div key={index} className="flex gap-2">
            <input className={`${field} font-mono sm:w-1/3`} aria-label={t('Name')} value={row.name} placeholder={type === 'stdio' ? 'API_TOKEN' : 'Authorization'} onChange={(event) => update(index, { name: event.target.value })} />
            <input className={`${field} font-mono`} aria-label={t('Value')} type="password" autoComplete="off" value={row.value} placeholder={row.saved ? t('Saved: leave empty to keep it') : t('Value')} onChange={(event) => update(index, { value: event.target.value })} />
            <button type="button" aria-label={t('Remove')} title={t('Remove')} className="rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-50" onClick={() => setRows(rows.filter((_, position) => position !== index))}><X size={15} /></button>
          </div>
        ))}
        <div><button type="button" className={smallButton} disabled={!secureStorage} onClick={() => setRows([...rows, { name: '', value: '', saved: false }])}><Plus size={14} /> {t('Add')}</button></div>
      </fieldset>}
      <label className="flex items-start gap-2 text-sm text-slate-300">
        <Switch checked={alwaysAsk} onChange={setAlwaysAsk} />
        <span>{t('Ask before every call, even for tools that only read')}</span>
      </label>
      {error && <p className="text-sm text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={smallButton} onClick={onCancel}>{t('Cancel')}</button>
        <button type="submit" disabled={busy} className="rounded-md bg-accent-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-accent-500 disabled:opacity-50">{t('Save')}</button>
      </div>
    </form>
  )
}

// Gli strumenti del servizio, dentro «Modifica»: l'utente accende solo quelli che vuole offrire all'assistente (all'inizio nessuno).
// Si cerca per nome o descrizione e si accendono o spengono tutti quelli trovati; l'assistente li vede come «prefisso__strumento».
function ToolPicker({ server, directory, projectLevel = false, onChanged }) {
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const tools = server.status?.tools || []
  // Nel progetto, per un servizio del computer: o vale la selezione generale (sola lettura) o il progetto ne ha una sua.
  const custom = projectLevel && server.projectTools !== null && server.projectTools !== undefined
  const locked = projectLevel && !custom
  const enabled = new Set(projectLevel ? server.effectiveTools : server.enabledTools)
  const needle = filter.trim().toLowerCase()
  const shown = needle ? tools.filter((tool) => `${tool.name} ${tool.description}`.toLowerCase().includes(needle)) : tools

  async function revoke(name) {
    setError('')
    try { await electronAPI.mcp.revokeTool(directory, server.id, name); onChanged() } catch (reason) { setError(reason.message) }
  }

  async function save(next) {
    setError('')
    try {
      if (projectLevel) await electronAPI.mcp.setProjectTools(directory, server.id, next)
      else await electronAPI.mcp.saveServer({ directory, server: { ...server, enabledTools: next } })
      onChanged()
    } catch (reason) { setError(reason.message) }
  }
  const toggle = (name, on) => save(on ? [...enabled, name] : [...enabled].filter((item) => item !== name))
  // «Tutti» e «Nessuno» valgono per gli strumenti trovati dal filtro: gli altri restano come sono.
  const setShown = (on) => {
    const names = new Set(shown.map((tool) => tool.name))
    save(on ? [...new Set([...enabled, ...names])] : [...enabled].filter((name) => !names.has(name)))
  }
  async function reload() {
    setBusy(true)
    setError('')
    try { await electronAPI.mcp.checkServer(directory, server.id) } catch (reason) { setError(reason.message) } finally { setBusy(false); onChanged() }
  }

  return (
    <div className="grid gap-3 rounded-lg border border-slate-800 bg-slate-950/40 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-medium text-slate-100">{t('Tools')} <span className="font-normal text-slate-500">{t('{on} of {total} on', { on: tools.filter((tool) => enabled.has(tool.name)).length, total: tools.length })}</span></h3>
        <button type="button" className={smallButton} disabled={busy} onClick={reload}><RefreshCw size={13} /> {busy ? t('Reading…') : t('Reload tools')}</button>
      </div>
      {projectLevel && (
        <div role="radiogroup" aria-label={t('Tools of this project')} className="flex flex-wrap gap-4 text-sm text-slate-300">
          <label className="flex items-center gap-2"><input type="radio" name={`tools-${server.id}`} checked={!custom} onChange={() => save(null)} /> {t('Use the selection of the computer')}</label>
          <label className="flex items-center gap-2"><input type="radio" name={`tools-${server.id}`} checked={custom} onChange={() => save([...server.enabledTools])} /> {t('Customize for this project')}</label>
        </div>
      )}
      {server.status && !server.status.ok && <p className="flex items-start gap-2 text-xs leading-5 text-amber-300"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {t('The service does not answer: {error}', { error: server.status.error || '' })}</p>}
      {tools.length > 0 && (
        <>
          <p className="text-xs leading-5 text-slate-500">{t('The assistant sees them as “{prefix}__tool”.', { prefix: server.slug })}</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-48 flex-1">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input className={`${field} pl-8`} type="search" aria-label={t('Search tools')} placeholder={t('Search tools')} value={filter} onChange={(event) => setFilter(event.target.value)} />
            </label>
            <button type="button" className={smallButton} disabled={!shown.length || locked} onClick={() => setShown(true)}>{needle ? t('Switch on the found ones') : t('Switch all on')}</button>
            <button type="button" className={smallButton} disabled={!shown.length || locked} onClick={() => setShown(false)}>{needle ? t('Switch off the found ones') : t('Switch all off')}</button>
          </div>
          {!shown.length && <p className="text-sm text-slate-400">{t('No tool matches.')}</p>}
          <ul className="grid max-h-96 gap-2 overflow-y-auto pr-1">
            {shown.map((tool) => (
              <li key={tool.name} className="flex items-start gap-3 text-sm">
                <Switch checked={enabled.has(tool.name)} disabled={locked} onChange={(value) => toggle(tool.name, value)} label={tool.name} />
                <span className="min-w-0">
                  <span className="font-mono text-slate-200"><span className="text-slate-500">{server.slug}__</span>{tool.name}</span>
                  <span className={`ml-2 rounded px-1.5 py-0.5 text-[11px] ${tool.readOnly ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>{tool.readOnly ? t('only reads') : (server.allowedTools || []).includes(tool.name) ? t('may change things: always allowed') : t('may change things: asks first')}</span>
                  {(server.allowedTools || []).includes(tool.name) && <button type="button" className="ml-2 text-[11px] text-slate-400 underline hover:text-slate-100" onClick={() => revoke(tool.name)}>{t('Ask again')}</button>}
                  {tool.description && <span className="mt-0.5 block text-xs leading-5 text-slate-400">{tool.description}</span>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {!tools.length && !busy && server.status?.ok && <p className="text-sm text-slate-400">{t('This service offers no tools.')}</p>}
      {!tools.length && !server.status && <p className="text-sm text-slate-400">{t('The tools have not been read yet: use “Reload tools”.')}</p>}
      {error && <p className="text-sm text-red-400">{error}</p>}
    </div>
  )
}

// Se il servizio risponde, a che punto è: la riga di stato della scheda.
function statusLine(server, checking, untrusted) {
  if (untrusted) return { tone: 'warn', text: t('Waiting for your confirmation') }
  if (server.missingCredentials) return { tone: 'warn', text: server.auth === 'oauth' ? t('Not signed in') : t('credentials missing on this computer') }
  if (checking) return { tone: 'idle', text: t('Checking…') }
  if (!server.status) return { tone: 'idle', text: t('Not checked yet') }
  if (!server.status.ok) return { tone: 'bad', text: t('Not reachable: {error}', { error: server.status.error || t('no answer') }) }
  return { tone: 'ok', text: t('Responding · {count} tools offered', { count: server.status.tools.length }) }
}
const TONES = { ok: 'bg-emerald-400', bad: 'bg-red-400', warn: 'bg-amber-400', idle: 'bg-slate-500' }

function ServerCard({ server, directory, secureStorage, toolLimit, used, onUse, onChanged }) {
  const dialogs = useDialogs()
  const [editing, setEditing] = useState(false)
  const [picking, setPicking] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const [signing, setSigning] = useState(false)
  const editable = server.scope === 'global' ? !directory : !server.inherited
  const target = server.scope === 'project' ? directory : null
  const untrusted = server.scope === 'project' && !server.trusted
  const reachable = !untrusted && !server.missingCredentials && (server.auth !== 'oauth' || server.signedIn)

  // All'apertura si controlla se il servizio risponde (il collegamento si riusa se è già aperto).
  async function check() {
    setChecking(true)
    try { await electronAPI.mcp.checkServer(directory || null, server.id) } catch { /* l'esito resta nello stato salvato */ } finally { setChecking(false); onChanged() }
  }
  useEffect(() => { if (reachable) check() }, [server.id, reachable]) // eslint-disable-line react-hooks/exhaustive-deps

  async function trust() {
    try { await electronAPI.mcp.trustServer(directory, server.id); onChanged() } catch (reason) { setError(reason.message) }
  }
  async function signIn() {
    setSigning(true)
    setError('')
    try { await electronAPI.mcp.signIn(directory || null, server.id); onChanged() } catch (reason) { setError(reason.message) } finally { setSigning(false) }
  }
  async function signOut() {
    try { await electronAPI.mcp.signOut(directory || null, server.id); onChanged() } catch (reason) { setError(reason.message) }
  }
  async function remove() {
    // La finestra di conferma dell'app (in Electron window.confirm lascia i campi non selezionabili).
    if (!(await dialogs.confirm(t('Remove the service “{name}”?', { name: server.name }), { danger: true, confirmLabel: t('Remove') }))) return
    try { await electronAPI.mcp.removeServer({ directory: target, id: server.id }); onChanged() } catch (reason) { setError(reason.message) }
  }

  const status = statusLine(server, checking, untrusted)
  // Nel progetto, per un servizio del computer, vale la scelta del progetto se c'è.
  const projectLevel = server.scope === 'global' && Boolean(directory)
  const toolCount = (server.effectiveTools || server.enabledTools).length
  // Un servizio acceso nel progetto ma senza strumenti accesi non dà nulla all'assistente: lo si dice, invece di tacere.
  const silent = onUse ? used && !toolCount : false
  return (
    <div className="grid gap-3 rounded-lg border border-slate-800 bg-slate-950/50 p-4">
      <div className="flex flex-wrap items-start gap-3">
        {onUse && <Switch checked={used} onChange={onUse} label={t('Use in this project')} />}
        <div className="min-w-0 flex-1">
          <p className="font-medium text-slate-100">{server.name} <span className="ml-1 text-xs font-normal text-slate-500">{server.type === 'stdio' ? t('program') : t('web address')}{server.inherited ? ` · ${t('from a parent project')}` : ''}</span></p>
          <p className="break-all font-mono text-xs text-slate-400">{server.type === 'stdio' ? [server.command, ...server.args].join(' ') : server.url}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${TONES[status.tone]}`} /> <span className={status.tone === 'bad' ? 'text-red-300' : undefined}>{status.text}</span></span>
            <span>· {toolCount ? t('{count} tools on', { count: toolCount }) : projectLevel ? t('No tool is on yet: open “Tools” and switch some on.') : t('No tool is on yet: open “Edit” and switch some on.')}{projectLevel && server.projectTools ? ` (${t('chosen by this project')})` : ''}</span>
            <span className="font-mono">· {server.slug}__…</span>
          </p>
          {toolLimit && toolCount > toolLimit && (!onUse || used) && <p className="mt-1 text-xs text-amber-300">{t('{count} tools are on, more than {limit}: the assistant does not get them one by one, it lists and calls them on request.', { count: toolCount, limit: toolLimit })}</p>}
          {silent && <p className="mt-1 text-xs text-amber-300">{t('Used in this project, but no tool is on: the assistant sees nothing of this service.')}</p>}
          {onUse && !used && <p className="mt-1 text-xs text-slate-500">{t('Not used in this project: the assistant does not see this service until you switch it on.')}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {reachable && <button type="button" aria-label={t('Check the service')} title={t('Check the service')} className={smallButton} disabled={checking} onClick={check}><RefreshCw size={13} className={checking ? 'animate-spin' : undefined} /></button>}
          {projectLevel && reachable && <button type="button" className={smallButton} onClick={() => setPicking((value) => !value)}>{picking ? t('Close') : t('Tools')}</button>}
          {editable && <button type="button" className={smallButton} onClick={() => setEditing((value) => !value)}><Pencil size={13} /> {editing ? t('Close') : t('Edit')}</button>}
          {editable && <button type="button" aria-label={t('Remove')} title={t('Remove')} className={smallButton} onClick={remove}><Trash2 size={13} /></button>}
        </div>
      </div>
      {server.auth === 'oauth' && !untrusted && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-slate-300">
          <span>{server.signedIn ? t('Signed in') : t('Not signed in')}</span>
          <button type="button" className={smallButton} disabled={signing || !server.clientId || !server.hasClientSecret} title={!server.hasClientSecret ? t('Edit the service and give the client ID and secret first') : undefined} onClick={signIn}>{signing ? t('Waiting for the browser…') : server.signedIn ? t('Sign in again') : t('Sign in')}</button>
          {server.signedIn && <button type="button" className={smallButton} onClick={signOut}>{t('Sign out')}</button>}
        </div>
      )}
      {untrusted && (
        <div className="grid gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100">
          <p className="flex items-start gap-2"><AlertTriangle size={15} className="mt-0.5 shrink-0" /> {server.type === 'stdio' ? t('This project asks to run this program on your computer, with your permissions. Check the command above before confirming. It will not start until you do, and you will be asked again if it changes.') : t('This project asks to connect to this address. Check it before confirming. It will not be used until you do, and you will be asked again if it changes.')}</p>
          <div><button type="button" className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-medium text-slate-950 hover:bg-amber-400" onClick={trust}><ShieldCheck size={14} /> {t('I trust it: allow')}</button></div>
        </div>
      )}
      {error && <p className="text-sm text-red-400">{error}</p>}
      {picking && projectLevel && reachable && <ToolPicker server={server} directory={directory} projectLevel onChanged={onChanged} />}
      {editing && (
        <>
          <ServerForm server={server} directory={target} secureStorage={secureStorage} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); onChanged() }} />
          {reachable && <ToolPicker server={server} directory={target} onChanged={onChanged} />}
        </>
      )}
    </div>
  )
}

/**
 * I servizi esterni (server MCP) che l'assistente può usare. Senza `project` sono le impostazioni generali (i servizi del computer);
 * con `project` (la cartella) sono quelle del progetto: quali servizi generali usa e quelli che definisce da sé. Ogni modifica si salva subito:
 * le credenziali stanno cifrate sul computer, la configurazione del progetto nella sua cartella `.ow`.
 */
export default function ServicesSettings({ project }) {
  const [data, setData] = useState(null)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(() => { electronAPI.mcp.list(project || undefined).then(setData).catch((reason) => setError(reason.message)) }, [project])
  useEffect(() => { load() }, [load])

  if (!data) return <p className="text-sm text-slate-400">{error || t('Loading…')}</p>
  const used = new Set(data.use)
  async function toggleUse(id, on) {
    const next = on ? [...used, id] : [...used].filter((item) => item !== id)
    try { await electronAPI.mcp.setUse(project, next); load() } catch (reason) { setError(reason.message) }
  }
  const finish = () => { setAdding(false); load() }

  return (
    <div className="grid grid-cols-1 gap-6">
      <section className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-950/40 p-6">
        <p className="max-w-2xl text-sm leading-6 text-slate-400">{project
          ? t('Services are external programs or sites (MCP servers) whose tools the assistant can use, for example to work on documents that live in the cloud. Choose which of the services of this computer this project uses, and add the ones that belong to this project only.')
          : t('Services are external programs or sites (MCP servers) whose tools the assistant can use, for example to work on documents that live in the cloud. Add them here; each project chooses which ones to use. The assistant sees only the tools you switch on, and asks you before a tool that may change something.')}</p>
        {error && <p className="text-sm text-red-400">{error}</p>}
      </section>

      {project && (
        <section className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-950/40 p-6">
          <h2 className="text-lg font-semibold">{t('Services of this computer')}</h2>
          {data.global.length === 0 && <p className="text-sm text-slate-400">{t('There are none yet: add them in the general settings, “Services”.')}</p>}
          {data.global.map((server) => <ServerCard key={server.id} server={server} directory={project} secureStorage={data.secureStorage} toolLimit={data.toolLimit} used={used.has(server.id)} onUse={(on) => toggleUse(server.id, on)} onChanged={load} />)}
        </section>
      )}

      <section className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-950/40 p-6">
        <h2 className="text-lg font-semibold">{project ? t('Services of this project') : t('Services')}</h2>
        {(project ? data.project : data.global).map((server) => <ServerCard key={server.id} server={server} directory={project} secureStorage={data.secureStorage} toolLimit={data.toolLimit} onChanged={load} />)}
        {!(project ? data.project : data.global).length && !adding && <p className="text-sm text-slate-400">{t('No services yet.')}</p>}
        {adding
          ? <ServerForm directory={project || null} secureStorage={data.secureStorage} onCancel={() => setAdding(false)} onSaved={finish} />
          : <div><button type="button" className="inline-flex items-center gap-2 rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-200 transition hover:bg-slate-800" onClick={() => setAdding(true)}><Plus size={15} /> {t('Add a service')}</button></div>}
      </section>
    </div>
  )
}
