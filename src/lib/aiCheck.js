import { t } from '../i18n/index.js'

// Richiesta del controllo «quanto sembra scritto da un'AI» (pulsante della barra del documento e comando /ai-check): il modello registra il punteggio con
// lo strumento set_ai_score. In chat si vede una pillola al posto del testo della richiesta (`hidden`); il testo scritto dall'utente dopo il comando
// (`extra`) è solo suo: resta visibile sotto la pillola e al modello arriva come contesto in più.
// Il documento va detto per nome (`document`: { id, title, path }): «questo documento», in una chat dove si è lavorato su un altro, veniva inteso come quell'altro.
// Con `documentId` la chat lo allega al messaggio e lo strumento set_ai_score registra il punteggio solo lì.
export function aiCheckRequest(extra = '', document = null) {
  const note = String(extra || '').trim()
  const { id, title, path } = document || {}
  const target = document
    ? `\n\nThe document to check is "${title}"${path ? ` (path: ${path})` : ''}: the one the user has asked about now, not any other document worked on in this conversation. ${path ? 'Pass this path to read_file and set_ai_score.' : 'It is not saved yet: it is the document in view, so do not pass a path.'}`
    : ''
  return {
    ...(id ? { documentId: id } : {}),
    text: `${t('Check how likely this document is to have been written by an AI rather than by a person, and record the result with the set_ai_score tool. Read the whole text first. Judge only from its style and structure, and be cautious: it is only an indication.')}${target}${note ? `\n\nThe user adds this context for the check: ${note}` : ''}`,
    attachment: { label: `${t('Checking whether the text was written by an AI')}${title ? ` — ${title}` : ''}`, source: 'ai-check', hidden: true, ...(note ? { extra: note } : {}) },
  }
}
