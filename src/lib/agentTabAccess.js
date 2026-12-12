import { getPreference, setPreference } from './preferences.js'

// Permessi dati dall'utente agli agenti esterni (MCP) per guardare la scheda web che ha in primo piano quando l'Isolamento web è acceso (vedi userTab in
// mcpRequests.js). «Consenti per questa pagina» ricorda l'indirizzo esatto, «Consenti sempre per questo dominio» il nome dell'host esatto (www.esempio.it e
// esempio.it sono due domini diversi, i sottodomini non sono compresi). Restano nelle preferenze dell'app, quindi anche dopo il riavvio e per tutti i progetti,
// finché l'utente non li toglie dalle Impostazioni > Strumenti. Una scheda vale per l'indirizzo che mostra in quel momento, non per la scheda in sé.
export const AGENT_TAB_ACCESS_PREFERENCE = 'openwriter.agentTabAccess'
const MAX_ENTRIES = 200

// Nome dell'host (minuscolo) di un indirizzo http o https, altrimenti ''.
export function hostOf(url) {
  try {
    const parsed = new URL(String(url))
    return /^https?:$/.test(parsed.protocol) ? parsed.hostname.toLowerCase() : ''
  } catch {
    return ''
  }
}

// Il valore salvato (JSON) come { pages, domains }; un valore illeggibile vale come nessun permesso.
export function parseAgentTabAccess(text) {
  try {
    const value = JSON.parse(text || '{}')
    const list = (items) => (Array.isArray(items) ? [...new Set(items.filter((item) => typeof item === 'string' && item))] : [])
    return { pages: list(value?.pages), domains: list(value?.domains) }
  } catch {
    return { pages: [], domains: [] }
  }
}

export const readAgentTabAccess = () => parseAgentTabAccess(getPreference(AGENT_TAB_ACCESS_PREFERENCE))

export function agentTabAllowed(url, access = readAgentTabAccess()) {
  if (!url) return false
  const host = hostOf(url)
  return access.pages.includes(url) || Boolean(host && access.domains.includes(host))
}

function save(access) {
  setPreference(AGENT_TAB_ACCESS_PREFERENCE, JSON.stringify({ pages: access.pages.slice(-MAX_ENTRIES), domains: access.domains.slice(-MAX_ENTRIES) }))
}

// `kind`: 'page' (l'indirizzo) o 'domain' (il suo host). Ritorna false se non c'è niente da ricordare (indirizzo non http/https).
export function allowAgentTab(kind, url) {
  const access = readAgentTabAccess()
  const value = kind === 'domain' ? hostOf(url) : hostOf(url) ? String(url) : ''
  if (!value) return false
  const key = kind === 'domain' ? 'domains' : 'pages'
  if (!access[key].includes(value)) save({ ...access, [key]: [...access[key], value] })
  return true
}

export function revokeAgentTab(kind, value) {
  const access = readAgentTabAccess()
  const key = kind === 'domain' ? 'domains' : 'pages'
  save({ ...access, [key]: access[key].filter((item) => item !== value) })
}

// Voce scritta a mano nella finestra dei permessi: per un dominio basta il nome (esempio.it) o un indirizzo da cui si prende l'host; per una pagina un indirizzo
// (senza schema si intende https://). Ritorna il valore da salvare, '' se non è un dominio o un indirizzo valido.
export function normalizeAgentTabEntry(kind, text) {
  const given = String(text || '').trim()
  if (!given || /\s/.test(given)) return ''
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(given) ? given : `https://${given}`
  const host = hostOf(withScheme)
  if (!host || !/^[a-z0-9.-]+$/.test(host) || !/[a-z0-9]\.[a-z0-9]/.test(host)) return ''
  if (kind === 'domain') return host
  try { return new URL(withScheme).href } catch { return '' }
}

// Aggiunge una voce scritta a mano; ritorna il valore salvato o '' se non era valida.
export function addAgentTabEntry(kind, text) {
  const value = normalizeAgentTabEntry(kind, text)
  if (!value) return ''
  const access = readAgentTabAccess()
  const key = kind === 'domain' ? 'domains' : 'pages'
  if (!access[key].includes(value)) save({ ...access, [key]: [...access[key], value] })
  return value
}
