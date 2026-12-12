import { getPreference } from './preferences.js'

// Isolamento web: le schede di lavoro degli agenti (assistente interno e agenti MCP) navigano in una sessione del browser separata da quella dell'utente,
// senza i suoi cookie, accessi e password salvate. La sessione vive in memoria (vedi AGENT_PARTITION in electron/main.cjs) e si svuota alla chiusura dell'app.
// Il valore generale (Impostazioni > Strumenti) è acceso finché l'utente non lo spegne; ogni progetto può scegliere diversamente ('on'/'off' in .ow/project.json,
// '' = segue quello generale). La scelta vale per le schede aperte da quel momento: una scheda già aperta resta nella sessione con cui è nata.
export const WEB_ISOLATION_PREFERENCE = 'openwriter.webIsolation'
export const BROWSER_PARTITION = 'persist:openwriter-browser'
export const AGENT_PARTITION = 'openwriter-agent'

export const generalWebIsolation = () => getPreference(WEB_ISOLATION_PREFERENCE) !== 'off'

// `projectChoice`: '' | 'on' | 'off'; `general`: il valore generale (true/false).
export const resolveWebIsolation = (projectChoice, general) => (projectChoice === 'on' ? true : projectChoice === 'off' ? false : Boolean(general))

// Valore efficace per il progetto aperto (senza progetto vale quello generale).
export async function webIsolationNow(api) {
  let choice = ''
  try {
    const settings = await api?.getProjectSettings?.()
    if (settings?.available) choice = settings.ai?.webIsolation || ''
  } catch { /* senza impostazioni del progetto vale quella generale */ }
  return resolveWebIsolation(choice, generalWebIsolation())
}
