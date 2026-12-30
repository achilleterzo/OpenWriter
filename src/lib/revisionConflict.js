import { documentRevision } from './documentRevision.js'
import { lineDiff } from './diffLines.js'

/**
 * Quando la riscrittura di un agente esterno è rifiutata perché il documento è cambiato, si dice anche che cosa è cambiato rispetto a quello che ha letto.
 * La nuova revisione si dà solo insieme al diff completo: da sola permetterebbe di ritentare con il testo vecchio, cancellando le modifiche.
 */
const MAX_KEPT = 8
const MAX_KEPT_CHARS = 2_000_000
const MAX_DIFF_CHARS = 4000
const CONTEXT = 2

// Testi restituiti da read_open_document, per revisione (i più recenti).
const reads = new Map()

export function rememberRead(markdown) {
  if (markdown.length > MAX_KEPT_CHARS) return
  const revision = documentRevision(markdown)
  reads.delete(revision)
  reads.set(revision, markdown)
  while (reads.size > MAX_KEPT) reads.delete(reads.keys().next().value)
}

// Righe cambiate (- letta, + attuale) con qualche riga attorno; null se supera il limite.
function formatDiff(base, current) {
  const lines = lineDiff(base.replace(/\r\n/g, '\n'), current.replace(/\r\n/g, '\n'))
  const out = []
  let size = 0
  let last = -1
  let baseLine = 0
  const numbers = lines.map((line) => (line.type === 'add' ? baseLine : (baseLine += 1)))
  for (let index = 0; index < lines.length; index += 1) {
    if (!lines.slice(Math.max(0, index - CONTEXT), index + CONTEXT + 1).some((line) => line.type !== 'same')) continue
    if (index !== last + 1) out.push(`@@ around line ${Math.max(1, numbers[index])} of the text you read @@`)
    last = index
    const line = `${lines[index].type === 'add' ? '+' : lines[index].type === 'del' ? '-' : ' '}${lines[index].text}`
    out.push(line)
    size += line.length + 1
    if (size > MAX_DIFF_CHARS) return null
  }
  return out.join('\n')
}

/** Il testo da aggiungere al rifiuto. `baseRevision`: quella che l'agente ha passato; `current`: il testo nell'editor adesso. */
export function describeRevisionConflict(baseRevision, current) {
  const base = reads.get(baseRevision)
  const diff = base === undefined ? null : formatDiff(base, current)
  if (!diff) return 'The changes since your read cannot be shown here (too many, or that read is no longer kept): read the document again.'
  return `Changes made after your read (- your version, + the current one):\n${diff}\n\nCurrent revision: "${documentRevision(current)}". Pass it only with a text that already includes these changes.`
}
