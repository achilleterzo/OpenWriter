/**
 * Stampa ed esportazioni di un documento, per il menu File (la scheda attiva) e per il menu del file manager (un file, aperto o no).
 */
import { Editor } from '@tiptap/core'
import { documentExtensions } from './documentSchema.js'
import { exportableHtml } from './exportHtml.js'
import { displaySource } from './imagePaths.js'
import { t } from '../i18n/index.js'

const electronAPI = window.electronAPI

/**
 * Un editor fuori dalla pagina per un file che non è aperto in una scheda: lo stesso schema dei documenti, quindi il risultato è quello che darebbe
 * la scheda. Chi lo riceve lo distrugge.
 */
export function detachedEditor({ content, contentType }, documentPath) {
  return new Editor({ extensions: documentExtensions({ resolveSource: (src) => displaySource(src, documentPath) }), content, contentType, editable: false })
}

/** Esegue `command` ('print', 'export-docx', 'export-pdf', 'export-markdown-embedded') sul documento di `editor`; l'esito va a `onStatus`. */
export async function runExportCommand(command, editor, { documentPath, name }, onStatus) {
  const options = { documentPath, name }
  if (command === 'print') await electronAPI.printDocument(exportableHtml(editor.getHTML()))
  if (command === 'export-docx' && await electronAPI.exportDocx(exportableHtml(editor.getHTML()), options)) onStatus(t('DOCX exported'))
  if (command === 'export-pdf' && await electronAPI.exportPdf(exportableHtml(editor.getHTML()), options)) onStatus(t('PDF exported'))
  if (command === 'export-markdown-embedded') {
    const result = await electronAPI.exportMarkdownEmbedded({ markdown: editor.getMarkdown(), ...options })
    if (!result) return
    const problems = result.missing + result.tooLarge
    onStatus(problems
      ? t('Markdown exported: {count} images embedded, {problems} could not be embedded (missing or too large)', { count: result.embedded, problems })
      : t('Markdown exported: {count} images embedded', { count: result.embedded }))
  }
}
