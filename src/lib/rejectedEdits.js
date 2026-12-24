// @ts-check
/**
 * Le modifiche dell'assistente che l'utente ha rifiutato, per documento.
 *
 * Rifiutare rimette il testo di prima, ma l'assistente non lo sa: alla richiesta successiva può rileggere il documento, trovare il testo "vecchio" e rifare la stessa
 * modifica. Qui si ricordano i rifiuti (testo che c'era prima e testo che l'assistente aveva messo): l'assistente li legge nel contesto e gli strumenti di modifica
 * rifiutano di riscriverli (`conflictWith`), salvo che l'utente li chieda di nuovo.
 *
 * @typedef {{ before: string, after: string, at: number }} Rejection  `before`: il testo che è tornato (vuoto se l'assistente aveva aggiunto); `after`: quello che l'utente ha rifiutato (vuoto se l'assistente aveva tolto)
 */

const MAX_PER_DOCUMENT = 40
const MAX_AGE_MS = 30 * 24 * 3600 * 1000
// Sotto questa lunghezza un testo è troppo corto per riconoscere una modifica (una parola, una virgola): non si confronta.
const MIN_CHARS = 8
const MIN_PARTIAL_CHARS = 20

/** @param {unknown} value */
// Si confronta il testo senza la sintassi Markdown (enfasi, titoli, citazioni): l'assistente scrive Markdown, il documento si legge come testo.
export const normalize = (value) => String(value ?? '').replace(/[*_`~#>[\]]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

/**
 * @param {{ getItem(key: string): string | null, setItem(key: string, value: string): void } | null} storage  dove si conservano (le preferenze dell'app); null = solo in memoria
 * @param {string} storageKey
 * @param {() => number} [now]
 */
export function createRejectedEdits(storage, storageKey = 'openwriter.rejectedEdits', now = () => Date.now()) {
  /** @type {Record<string, Rejection[]> | null} */
  let cache = null

  function load() {
    if (cache) return cache
    try { cache = JSON.parse(storage?.getItem(storageKey) || '{}') || {} } catch { cache = {} }
    return cache
  }
  const save = () => { try { storage?.setItem(storageKey, JSON.stringify(cache)) } catch { /* senza archivio vale per questa sessione */ } }
  /** @param {string} key */
  const fresh = (key) => (load()[key] || []).filter((item) => now() - item.at < MAX_AGE_MS)

  return {
    /** @param {string} key  il documento (percorso del file, o l'id della scheda se non è salvato) */
    list: (key) => fresh(key),
    /**
     * @param {string} key
     * @param {{ before: string, after: string }} edit
     */
    add(key, { before, after }) {
      if (!key || normalize(before) === normalize(after)) return
      const list = [...fresh(key).filter((item) => normalize(item.before) !== normalize(before) || normalize(item.after) !== normalize(after)), { before, after, at: now() }]
      load()[key] = list.slice(-MAX_PER_DOCUMENT)
      save()
    },
    /** @param {string} key */
    clear(key) {
      if (!load()[key]) return
      delete load()[key]
      save()
    },
  }
}

/**
 * La modifica che l'assistente sta per fare rifà una già rifiutata?
 * - ripropone il testo rifiutato (lo contiene, o ne è un tratto sostanzioso) e il documento non lo ha già;
 * - o toglie un testo che l'utente aveva rimesso al posto di una cancellazione.
 * `find` è il tratto che si sostituisce (assente per un'aggiunta o una riscrittura intera), `replacement` il testo nuovo, `current` il documento di adesso (testo semplice);
 * `insert`: è un'aggiunta, che non toglie nulla.
 *
 * @param {Rejection[]} list
 * @param {{ find?: string | null, replacement?: string, current?: string, insert?: boolean }} edit
 * @returns {Rejection | null}
 */
export function conflictWith(list, { find = null, replacement = '', current = '', insert = false }) {
  const next = normalize(replacement)
  const now = normalize(current)
  const target = find === null ? null : normalize(find)
  for (const item of list) {
    const after = normalize(item.after)
    const before = normalize(item.before)
    if (after.length >= MIN_CHARS) {
      if (next.includes(after) && !now.includes(after)) return item
      if (next.length >= MIN_PARTIAL_CHARS && after.includes(next) && !now.includes(after)) return item
    }
    if (!insert && before.length >= MIN_CHARS && after.length < MIN_CHARS && now.includes(before) && !next.includes(before)) {
      // L'utente ha rifiutato una cancellazione: ora ritoglie lo stesso testo (nel tratto indicato, o riscrivendo tutto).
      if (target === null || target.includes(before) || before.includes(target)) return item
    }
  }
  return null
}

/**
 * Il testo per l'assistente: che cosa l'utente ha rifiutato in questo documento.
 * @param {string} title
 * @param {Rejection[]} list
 * @param {number} [limit]
 */
export function rejectionsNote(title, list, limit = 600) {
  if (!list.length) return ''
  const clip = (/** @type {string} */ text) => (text.length > limit ? `${text.slice(0, limit)}…` : text)
  const lines = list.slice(-10).map((item) => (item.after.trim()
    ? `- Rejected: """${clip(item.after.trim())}"""${item.before.trim() ? ` (the text stays as: """${clip(item.before.trim())}""")` : ' (the passage was removed again)'}`
    : `- Rejected the removal of: """${clip(item.before.trim())}""" (it was put back)`))
  return `Edits to "${title}" that the user REJECTED (the document was restored). Do not apply them again, not even reworded, unless the user asks for exactly that in their latest message:\n${lines.join('\n')}`
}
