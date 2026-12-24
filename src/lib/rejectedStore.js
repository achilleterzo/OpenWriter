import { getPreference, setPreference } from './preferences.js'
import { createRejectedEdits } from './rejectedEdits.js'

// Le modifiche rifiutate dall'utente (vedi rejectedEdits.js), conservate nei dati dell'app: sopravvivono ai riavvii.
export const rejectedEdits = createRejectedEdits({ getItem: getPreference, setItem: setPreference })

// La chiave di un documento: il file, o la scheda se non è ancora salvato.
export const rejectionKey = (tab) => tab?.filePath || (tab?.id ? `tab:${tab.id}` : '')
