import { useEffect, useMemo, useRef, useState } from 'react'
import { findMatches, replaceAll, replaceOne } from '../lib/textSearch.js'
import { writeTextarea } from '../lib/textFormat.js'
import FindPanel from './FindPanel.jsx'
import { t } from '../i18n/index.js'

/**
 * Trova / Sostituisci su un campo di testo (lettore testuale e vista sorgente del Markdown): stessa barra dell'editor dei documenti (FindPanel), ma la ricerca lavora sul testo (textSearch.js).
 * Le corrispondenze si evidenziano dietro il campo di testo (`onMarks`), e quella corrente si porta in vista (`onReveal`). Una sostituzione si scrive nel campo (`getTextarea`), così Ctrl+Z la annulla;
 * se non si può, `onText` riceve il testo nuovo. `skip(text)` dà i tratti da non toccare.
 */
export default function TextFindBar({ text, onText, onMarks, onReveal, replaceMode, onReplaceMode, focusToken, initialQuery, onClose, getTextarea, skip, readOnly = false }) {
  const [query, setQuery] = useState(initialQuery || '')
  const [replacement, setReplacement] = useState('')
  const [options, setOptions] = useState({ caseSensitive: false, wholeWord: false, regex: false })
  const [current, setCurrent] = useState(0)
  const findInput = useRef(null)
  const replaceInput = useRef(null)

  const { matches, error, truncated } = useMemo(() => findMatches(text, { query, ...options, skip: skip?.(text) }), [text, query, options, skip])
  const count = matches.length
  const index = count ? Math.min(current, count - 1) : 0

  // Una ricerca nuova riparte dalla prima corrispondenza.
  useEffect(() => { setCurrent(0) }, [query, options])

  useEffect(() => {
    if (initialQuery) setQuery(initialQuery)
    findInput.current?.focus()
    findInput.current?.select()
  }, [focusToken]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (replaceMode) replaceInput.current?.focus() }, [replaceMode, focusToken])

  // Le evidenziazioni seguono le corrispondenze e la corrente; alla chiusura spariscono.
  useEffect(() => { onMarks(matches.map((match, position) => ({ from: match.from, to: match.to, current: position === index }))) }, [matches, index]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onMarks(null), []) // eslint-disable-line react-hooks/exhaustive-deps

  const go = (step) => {
    if (!count) return
    const next = (index + step + count) % count
    setCurrent(next)
    onReveal(matches[next].from)
  }

  // La corrente appena trovata (digitando) si porta in vista: così si vede subito dove sta.
  useEffect(() => { if (count) onReveal(matches[index].from) }, [matches, index]) // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (next) => {
    const area = getTextarea?.()
    if (!area || !writeTextarea(area, next)) onText(next)
  }
  const replaceCurrent = () => {
    if (!count || readOnly) return
    commit(replaceOne(text, matches[index], replacement).text)
  }
  const replaceEverything = () => {
    if (!count || readOnly) return
    // `matches` è limitato per la visualizzazione: per sostituire tutto si ricalcolano senza limite.
    const all = truncated ? findMatches(text, { query, ...options, skip: skip?.(text), limit: Infinity }).matches : matches
    commit(replaceAll(text, all, replacement).text)
  }

  const toggle = (key) => setOptions((value) => ({ ...value, [key]: !value[key] }))
  const status = !query ? '' : error ? t('Invalid expression') : count ? `${index + 1} di ${count}${truncated ? '+' : ''}` : t('No results')

  return (
    <FindPanel
      query={query} onQuery={setQuery} replacement={replacement} onReplacement={setReplacement} options={options} onToggle={toggle}
      status={status} error={error} count={count} replaceMode={replaceMode} onReplaceMode={onReplaceMode}
      onFindKeyDown={(event) => {
        if (event.key === 'Enter') { event.preventDefault(); go(event.shiftKey ? -1 : 1) }
        if (event.key === 'Escape') { event.preventDefault(); onClose() }
      }}
      onReplaceKeyDown={(event) => {
        if (event.key === 'Enter') { event.preventDefault(); replaceCurrent() }
        if (event.key === 'Escape') { event.preventDefault(); onClose() }
      }}
      onPrevious={() => go(-1)} onNext={() => go(1)} onReplace={replaceCurrent} onReplaceAll={replaceEverything}
      onClose={onClose} findRef={findInput} replaceRef={replaceInput}
    />
  )
}
