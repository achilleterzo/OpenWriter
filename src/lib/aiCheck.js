import { t } from '../i18n/index.js'

// Richiesta del controllo «quanto sembra scritto da un'AI» (pulsante della barra del documento e comando /ai-check): il modello registra il punteggio con
// lo strumento set_ai_score. In chat si vede una pillola al posto del testo della richiesta (`hidden`); il testo scritto dall'utente dopo il comando
// (`extra`) è solo suo: resta visibile sotto la pillola e al modello arriva come contesto in più.
export function aiCheckRequest(extra = '') {
  const note = String(extra || '').trim()
  return {
    text: `${t('Check how likely this document is to have been written by an AI rather than by a person, and record the result with the set_ai_score tool. Read the whole text first. Judge only from its style and structure, and be cautious: it is only an indication.')}${note ? `\n\nThe user adds this context for the check: ${note}` : ''}`,
    attachment: { label: t('Checking whether the text was written by an AI'), source: 'ai-check', hidden: true, ...(note ? { extra: note } : {}) },
  }
}
