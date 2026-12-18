import { Fragment } from '@tiptap/pm/model'
import { merge3 } from './merge3.js'

/**
 * Un documento aperto cambia su disco mentre l'editor ha modifiche non salvate: si fondono per blocchi di primo livello (vedi merge3.js).
 * I tre testi si leggono con lo stesso lettore Markdown dell'editor e si confrontano come nodi (`node.eq`), non come testo: il Markdown riscritto dall'editor
 * può differire dal file anche senza modifiche (spazi, `*` o `_`, numerazione degli elenchi) e un confronto per righe vedrebbe cambiamenti che non ci sono.
 */

// I blocchi di primo livello di un testo Markdown, come nodi dello schema dell'editor.
export function blocksOfMarkdown(editor, markdown) {
  const document = editor.schema.nodeFromJSON(editor.markdown.parse(String(markdown)))
  const blocks = []
  document.forEach((node) => { blocks.push(node) })
  return blocks
}

export function blocksOfEditor(editor) {
  const blocks = []
  editor.state.doc.forEach((node) => { blocks.push(node) })
  return blocks
}

/**
 * → il risultato di `merge3` sui blocchi (`merged`, `conflicts`, `fromTheirs`, `identical`), o null se non si può fondere: manca la base, o un testo non si legge.
 * `baseMarkdown` è il contenuto del file all'ultima lettura o scrittura dell'app; `theirsMarkdown` quello di adesso sul disco.
 */
export function mergeExternalChange(editor, baseMarkdown, theirsMarkdown) {
  if (typeof baseMarkdown !== 'string' || typeof theirsMarkdown !== 'string') return null
  try {
    return merge3(blocksOfMarkdown(editor, baseMarkdown), blocksOfEditor(editor), blocksOfMarkdown(editor, theirsMarkdown), (left, right) => left.eq(right))
  } catch (error) {
    console.error('Fusione non possibile:', error)
    return null
  }
}

/**
 * Mette nell'editor ciò che viene dal disco: i tratti cambiati solo là e, nei conflitti, la versione del disco al posto di quella dell'editor.
 * Si applica con `track` (di norma `trackEdit`): ogni tratto resta «da rivedere», con il testo di prima (quello dell'editor) in sosta. Accettare tiene la versione del disco,
 * rifiutare rimette quella dell'editor, e l'annullamento (Ctrl+Z) torna indietro come per ogni modifica. I tratti cambiati solo nell'editor non si toccano.
 * → { applied, conflicts } (quanti tratti dal disco e, tra questi, quanti in conflitto), o null se non si è potuto applicare (l'editor resta com'era).
 */
export function applyExternalMerge(editor, result, track) {
  const regions = [...result.fromTheirs.map((region) => ({ ...region, conflict: false })), ...result.conflicts.map((region) => ({ ...region, conflict: true }))]
    .sort((left, right) => right.mineFrom - left.mineFrom)
  if (!regions.length) return { applied: 0, conflicts: 0 }
  try {
    const starts = []
    let position = 0
    editor.state.doc.forEach((node) => { starts.push(position); position += node.nodeSize })
    const startOf = (index) => (index < starts.length ? starts[index] : editor.state.doc.content.size)
    track(editor, () => {
      const { tr } = editor.state
      // Dal fondo verso l'inizio, così le posizioni dei tratti più in alto restano valide.
      for (const region of regions) tr.replaceWith(startOf(region.mineFrom), startOf(region.mineTo), Fragment.from(region.theirs))
      editor.view.dispatch(tr)
    }, { source: 'external' })
    return { applied: regions.length, conflicts: result.conflicts.length }
  } catch (error) {
    console.error('Modifica esterna non applicabile:', error)
    return null
  }
}
