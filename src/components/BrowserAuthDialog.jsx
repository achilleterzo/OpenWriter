import { useEffect, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { t } from '../i18n/index.js'

const electronAPI = window.electronAPI
const field = 'w-full rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-accent-400'

function AuthForm({ request, onAnswer }) {
  const [username, setUsername] = useState(request.username)
  const [password, setPassword] = useState('')
  const [save, setSave] = useState(Boolean(request.username) && request.saveable)
  const site = request.origin.replace(/^https?:\/\//, '')
  return (
    <form role="dialog" aria-modal="true" aria-label={t('Sign in to {site}', { site })} className="grid w-full max-w-sm gap-3 rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-2xl"
      onSubmit={(event) => { event.preventDefault(); onAnswer({ username, password, save }) }}
      onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onAnswer(null) } }}>
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-50"><KeyRound size={16} className="shrink-0 text-accent-400" /><span className="min-w-0 break-all">{t('Sign in to {site}', { site })}</span></h2>
      {request.realm && <p className="break-words text-xs text-slate-400">{t('The site says: “{realm}”', { realm: request.realm })}</p>}
      {request.retry && <p role="alert" className="text-xs text-rose-400">{t('The user name or password was not accepted.')}</p>}
      {!request.secure && <p className="text-xs text-amber-300">{t('This connection is not secure: the password travels unencrypted and cannot be saved.')}</p>}
      <input autoFocus={!request.username} value={username} aria-label={t('User name')} placeholder={t('User name')} autoComplete="off" spellCheck={false} className={field} onChange={(event) => setUsername(event.target.value)} />
      <input autoFocus={Boolean(request.username)} type="password" value={password} aria-label={t('Password')} placeholder={t('Password')} className={field} onChange={(event) => setPassword(event.target.value)} />
      {request.saveable && <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={save} onChange={(event) => setSave(event.target.checked)} />{t('Save for this site')}</label>}
      <div className="flex justify-end gap-2">
        <button type="button" className="rounded px-3 py-1.5 text-sm text-slate-300 transition hover:bg-slate-800" onClick={() => onAnswer(null)}>{t('Cancel')}</button>
        <button type="submit" className="rounded bg-accent-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-accent-500">{t('Sign in')}</button>
      </div>
    </form>
  )
}

/**
 * La richiesta di accesso HTTP di un sito aperto nel browser interno (vedi electron/browser-auth.cjs). Più richieste si mostrano una alla volta.
 */
export default function BrowserAuthDialog() {
  const [queue, setQueue] = useState([])
  useEffect(() => {
    const api = electronAPI?.browserAuth
    const offRequest = api?.onRequest((request) => setQueue((current) => [...current, request]))
    const offDismiss = api?.onDismiss((requestId) => setQueue((current) => current.filter((item) => item.requestId !== requestId)))
    return () => { offRequest?.(); offDismiss?.() }
  }, [])
  const request = queue[0]
  if (!request) return null
  const answer = (value) => {
    setQueue((current) => current.filter((item) => item.requestId !== request.requestId))
    electronAPI.browserAuth.respond(request.requestId, value)
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <AuthForm key={request.requestId} request={request} onAnswer={answer} />
    </div>
  )
}
