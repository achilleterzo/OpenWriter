/**
 * Stato di sessione (ADR 0008, modalità ombra): un documento Markdown, `.ow/chat/<id>.state.md`, che accompagna una conversazione e ne tiene
 * il filo: obiettivo, decisioni e perché, cosa è fatto, cosa è stato prodotto, cosa resta, e soprattutto ciò che l'utente ha corretto e ciò che
 * si è scartato. Lo scrive un modello a parte, come PATCH di poche operazioni (non come riscrittura), così ogni aggiornamento INTEGRA lo stato
 * precedente invece di riassumerlo di nuovo: non ci sono riassunti di riassunti. Ogni voce cita i messaggi da cui viene (`m12`), e la conversazione
 * integrale resta nel suo JSON, quindi ogni voce si può verificare.
 *
 * In modalità ombra lo stato si produce e si mostra, ma NON sostituisce la cronologia inviata al modello.
 */

// `protected`: voci che non si cancellano e non si riscrivono mai, si possono solo dichiarare superate da un'altra (ciò che si è deciso di evitare conta
// quanto ciò che si deve fare, ed è la prima cosa che un riassunto perde).
export const SECTIONS = [
  { key: 'goal', prefix: 'G', title: 'Goal of the session' },
  { key: 'decisions', prefix: 'D', title: 'Decisions and their reasons' },
  { key: 'done', prefix: 'O', title: 'Operations completed' },
  { key: 'artifacts', prefix: 'A', title: 'Documents and artifacts' },
  { key: 'pending', prefix: 'P', title: 'Pending work and errors' },
  { key: 'corrections', prefix: 'C', title: 'Corrections and preferences', protected: true },
  { key: 'discarded', prefix: 'X', title: 'Discarded alternatives', protected: true },
]
const ORIGINAL_TITLE = 'Original request'

// Quando si aggiorna: dopo almeno questi caratteri di conversazione non ancora coperta (i turni recenti restano fuori e interi).
export const THRESHOLD_CHARS = 16000
export const KEEP_RECENT_USER_TURNS = 6
const MAX_TRANSCRIPT_CHARS = 30000
const MAX_MESSAGE_CHARS = 1500
const MAX_TOOL_CHARS = 300
const MAX_ORIGINAL_CHARS = 2000
const MAX_ITEM_CHARS = 600

const oneLine = (value, limit) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit)
const sectionOf = (key) => SECTIONS.find((section) => section.key === key)

export function emptyState() {
  return { coveredUpTo: 0, anchor: '', updatedAt: '', model: '', lastRejected: 0, original: '', sections: Object.fromEntries(SECTIONS.map((section) => [section.key, []])) }
}

// ───── Formato: lettura e scrittura ─────

const ITEM = /^-\s+(~~)?\*\*([A-Z])(\d+)\*\*\s+(.*)$/

function parseItem(line) {
  const match = ITEM.exec(line.trim())
  if (!match) return null
  let rest = match[4]
  let supersededBy = null
  const superseded = /\s*→\s*superseded by\s+\*\*([A-Z]\d+)\*\*\s*$/.exec(rest)
  if (superseded) { supersededBy = superseded[1]; rest = rest.slice(0, superseded.index) }
  let refs = []
  const cited = /\s*_\(([^)]*)\)_\s*$/.exec(rest)
  if (cited) { refs = [...cited[1].matchAll(/m(\d+)/g)].map((entry) => Number(entry[1])); rest = rest.slice(0, cited.index) }
  if (match[1]) rest = rest.replace(/~~\s*$/, '')
  return { id: `${match[2]}${match[3]}`, text: rest.trim(), refs, supersededBy }
}

// Tollerante: l'utente può aver modificato il file a mano. Quello che non si riconosce si ignora.
export function parseState(markdown) {
  const state = emptyState()
  const source = String(markdown || '').replace(/\r\n/g, '\n')
  let body = source
  const front = /^---\n([\s\S]*?)\n---\n?/.exec(source)
  if (front) {
    body = source.slice(front[0].length)
    for (const line of front[1].split('\n')) {
      const [key, ...rest] = line.split(':')
      const value = rest.join(':').trim()
      if (key === 'coveredUpTo') state.coveredUpTo = Math.max(0, Number.parseInt(value, 10) || 0)
      else if (key === 'anchor') state.anchor = value
      else if (key === 'updatedAt') state.updatedAt = value
      else if (key === 'model') state.model = value
      else if (key === 'lastRejected') state.lastRejected = Math.max(0, Number.parseInt(value, 10) || 0)
    }
  }
  let current = null
  const quote = []
  for (const line of body.split('\n')) {
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (heading) {
      current = heading[1] === ORIGINAL_TITLE ? 'original' : (SECTIONS.find((section) => section.title === heading[1])?.key || null)
      continue
    }
    if (current === 'original') { const text = /^>\s?(.*)$/.exec(line); if (text) quote.push(text[1]); continue }
    if (!current) continue
    const item = parseItem(line)
    if (item) state.sections[current].push(item)
  }
  state.original = quote.join('\n').trim()
  return state
}

export function renderState(state) {
  const lines = [
    '---',
    `coveredUpTo: ${state.coveredUpTo}`,
    `anchor: ${state.anchor || ''}`,
    `updatedAt: ${state.updatedAt}`,
    `model: ${state.model}`,
    `lastRejected: ${state.lastRejected || 0}`,
    '---',
    '',
    '# Session state',
    '',
    `Kept by OpenWriter for this conversation. Every item cites the messages it comes from (m12 is the 12th message of the conversation, which stays whole in the chat). You can correct it by hand: what is written under "${sectionOf('corrections').title}" and "${sectionOf('discarded').title}" is never deleted by the assistant, only marked as superseded.`,
    '',
    `## ${ORIGINAL_TITLE}`,
    '',
    ...(state.original ? state.original.split('\n').map((line) => `> ${line}`) : ['> (none yet)']),
  ]
  for (const section of SECTIONS) {
    lines.push('', `## ${section.title}`, '')
    const items = state.sections[section.key] || []
    if (!items.length) { lines.push('_(nothing yet)_'); continue }
    for (const item of items) {
      const refs = item.refs?.length ? ` _(${item.refs.map((ref) => `m${ref}`).join(', ')})_` : ''
      lines.push(item.supersededBy ? `- ~~**${item.id}** ${item.text}~~${refs} → superseded by **${item.supersededBy}**` : `- **${item.id}** ${item.text}${refs}`)
    }
  }
  return `${lines.join('\n')}\n`
}

// ───── Patch ─────

const cleanRefs = (value, messageCount) => [...new Set((Array.isArray(value) ? value : []).map((ref) => Number(String(ref).replace(/^m/i, ''))).filter((ref) => Number.isInteger(ref) && ref >= 1 && ref <= messageCount))].sort((a, b) => a - b)

function nextId(state, section) {
  let highest = 0
  for (const item of state.sections[section.key]) highest = Math.max(highest, Number(item.id.slice(1)) || 0)
  return `${section.prefix}${highest + 1}`
}

/**
 * Le operazioni: add {section, text, refs}, update {section, id, text, refs} (non nelle sezioni protette), close {section: 'pending', id}
 * (si chiude una cosa da fare), supersede {section, id, text, refs} (la voce vecchia resta, barrata, e rimanda alla nuova). Non esiste «remove».
 * Una voce nuova o che ne sostituisce un'altra deve citare almeno un messaggio. Ciò che non è valido si scarta e si conta (`rejected`).
 */
export function applyPatch(state, patch, { messageCount = Number.MAX_SAFE_INTEGER } = {}) {
  const next = structuredClone(state)
  const rejected = []
  let applied = 0
  for (const op of Array.isArray(patch?.ops) ? patch.ops : []) {
    const section = sectionOf(op?.section)
    const reject = (reason) => rejected.push({ op, reason })
    if (!section) { reject('unknown section'); continue }
    const items = next.sections[section.key]
    const text = oneLine(op.text, MAX_ITEM_CHARS)
    const refs = cleanRefs(op.refs, messageCount)
    const target = op.id ? items.find((item) => item.id === String(op.id)) : null
    if (op.op === 'add') {
      if (!text || !refs.length) { reject('an item needs a text and at least one message reference'); continue }
      items.push({ id: nextId(next, section), text, refs, supersededBy: null })
    } else if (op.op === 'update') {
      if (section.protected) { reject('this section is never rewritten: supersede the item instead'); continue }
      if (!target || target.supersededBy || !text) { reject('unknown or superseded item, or empty text'); continue }
      target.text = text
      target.refs = [...new Set([...target.refs, ...refs])].sort((a, b) => a - b)
    } else if (op.op === 'close') {
      if (section.key !== 'pending') { reject('only pending items are closed'); continue }
      if (!target) { reject('unknown item'); continue }
      next.sections.pending = items.filter((item) => item !== target)
    } else if (op.op === 'supersede') {
      if (!target || target.supersededBy) { reject('unknown or already superseded item'); continue }
      if (!text || !refs.length) { reject('the new item needs a text and at least one message reference'); continue }
      const replacement = { id: nextId(next, section), text, refs, supersededBy: null }
      items.push(replacement)
      target.supersededBy = replacement.id
    } else { reject('unknown operation'); continue }
    applied += 1
  }
  return { state: next, applied, rejected }
}

// La risposta del modello: JSON, magari in un blocco di codice o con una frase intorno.
export function parsePatch(reply) {
  const text = String(reply || '')
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  const candidates = [fenced?.[1], text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)].filter(Boolean)
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate)
      if (value && Array.isArray(value.ops)) return value
    } catch { /* prossimo tentativo */ }
  }
  return null
}

// ───── Cosa mandare al compattatore ─────

const stripCalls = (text) => String(text || '').replace(/<tool_call>[\s\S]*?<\/tool_call>/g, '').replace(/<next_prompt>[\s\S]*?<\/next_prompt>/g, '').trim()

const brief = (args) => oneLine(typeof args === 'string' ? args : JSON.stringify(args ?? {}), 160)

// Un messaggio della conversazione, come riga del resoconto; `n` è il numero del messaggio (m1 è il primo).
export function transcriptLine(message, n) {
  if (message.role === 'user') return `[m${n}] USER: ${oneLine(message.content, MAX_MESSAGE_CHARS)}`
  if (message.role === 'tool') return `[m${n}] TOOL RESULT ${message.name || ''}${message.error ? ' (error)' : ''}: ${oneLine(message.content, MAX_TOOL_CHARS)}`
  if (message.error) return `[m${n}] ERROR: ${oneLine(message.content, MAX_MESSAGE_CHARS)}`
  if (message.toolCall) return `[m${n}] ASSISTANT called ${message.toolCall.name}(${brief(message.toolCall.arguments)})`
  return `[m${n}] ASSISTANT: ${oneLine(stripCalls(message.content), MAX_MESSAGE_CHARS)}`
}

/**
 * Quali messaggi si possono coprire adesso: quelli dopo `coveredUpTo` e prima degli ultimi `keepRecent` turni dell'utente (che restano interi e fuori
 * dallo stato). Risposta { from, to, lines, chars } (intervallo [from, to) di indici, `lines` il resoconto), o null se non c'è abbastanza da coprire.
 */
export function pickWindow(messages, state, { keepRecent = KEEP_RECENT_USER_TURNS, threshold = THRESHOLD_CHARS, maxChars = MAX_TRANSCRIPT_CHARS } = {}) {
  // threshold 0 (comando /compact): si copre quel che c'è, anche poco, ma sempre fuori gli ultimi turni.
  const users = messages.map((message, index) => (message.role === 'user' ? index : -1)).filter((index) => index >= 0)
  const limit = users.length > keepRecent ? users[users.length - keepRecent] : 0
  const from = Math.min(state.coveredUpTo, messages.length)
  if (limit <= from) return null
  const lines = []
  let chars = 0
  let to = from
  for (let index = from; index < limit; index += 1) {
    const line = transcriptLine(messages[index], index + 1)
    if (lines.length && chars + line.length > maxChars) break
    lines.push(line)
    chars += line.length
    to = index + 1
  }
  // Se la finestra si è fermata prima del limite (tetto di caratteri), si arretra fino all'ultimo messaggio dell'utente: un giro con strumenti non si taglia a metà,
  // altrimenti con la sostituzione il modello riceverebbe un risultato di strumento senza la sua chiamata. Senza un confine utile, per ora non si copre nulla.
  if (to < limit) {
    let boundary = to
    while (boundary > from && messages[boundary]?.role !== 'user') boundary -= 1
    if (boundary <= from) return null
    lines.length = boundary - from
    chars = lines.reduce((sum, line) => sum + line.length, 0)
    to = boundary
  }
  return chars >= threshold ? { from, to, lines, chars } : null
}

const SYSTEM = [
  'You keep the "session state" of a conversation between a user and a writing assistant: a short Markdown document that lets the work continue without the old messages. You do NOT write the document: you answer with a PATCH, a list of operations, in JSON.',
  'You receive the CURRENT STATE and the NEW MESSAGES (each one numbered [m<number>]). Add only what the new messages contribute. Never restate or reword what is already in the state, and never summarise the state again: the items already there stay as they are.',
  'Sections (use these keys): goal, decisions (what was decided and WHY), done (operations completed), artifacts (documents and files produced or changed, with their paths), pending (what is still to do, and errors), corrections (what the USER asked to change, correct or do differently, or a preference they stated), discarded (alternatives that were ruled out, and why).',
  'Operations: {"op":"add","section":K,"text":T,"refs":[numbers]}; {"op":"update","section":K,"id":ID,"text":T,"refs":[numbers]} (not in corrections or discarded); {"op":"close","section":"pending","id":ID} when a pending item is done; {"op":"supersede","section":K,"id":ID,"text":T,"refs":[numbers]} when something earlier is replaced by a new decision or correction (the old item stays, struck through). There is no delete.',
  'Rules. Every add and supersede cites at least one message number in "refs" (numbers only, no "m"). One short line per item, in the language of the conversation. For "corrections" quote the user\'s words verbatim, in quotation marks: a correction, a preference or an exclusion is as important as a task, and it is the first thing to lose when summarising, so look for them explicitly (things like "no, not that", "instead", "always", "never", "I prefer", "leave it as it was"). For "discarded" say what was rejected and by whom. Do not invent: if the messages do not say it, do not write it. Tool results are only evidence of what was done: do not copy their content.',
  'Answer with ONLY a JSON object {"ops":[…]}, nothing else. If there is nothing to add, answer {"ops":[]}.',
].join('\n\n')

export function buildPrompt(state, window) {
  const current = renderState(state)
  return [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: `CURRENT STATE:\n"""\n${current}\n"""\n\nNEW MESSAGES (m${window.from + 1} to m${window.to}):\n"""\n${window.lines.join('\n')}\n"""\n\nAnswer with the JSON patch.` },
  ]
}

const firstUserText = (messages) => oneLine(messages.find((message) => message.role === 'user')?.content, MAX_ORIGINAL_CHARS)

/**
 * Un aggiornamento: se la conversazione ha abbastanza da coprire, chiede il patch a `ask(messages) → testo` e lo applica allo stato.
 * Risposta null (niente da fare), { failed } (il modello non ha dato un patch leggibile) o { markdown, applied, rejected, covered }.
 */
export async function compactSession({ messages, markdown = '', ask, model = '', force = false, now = () => new Date().toISOString() }) {
  const state = markdown.trim() ? parseState(markdown) : emptyState()
  if (!state.original) state.original = firstUserText(messages)
  const window = pickWindow(messages, state, force ? { threshold: 0 } : {})
  if (!window) return null
  const patch = parsePatch(await ask(buildPrompt(state, window)))
  if (!patch) return { failed: 'unreadable' }
  const { state: next, applied, rejected } = applyPatch(state, patch, { messageCount: messages.length })
  next.coveredUpTo = window.to
  next.anchor = anchorOf(messages, window.to)
  next.updatedAt = now()
  next.model = model
  next.lastRejected = rejected.length
  return { markdown: renderState(next), applied, rejected, covered: window.to }
}

// ───── Sostituzione della cronologia (passo 3 dell'ADR 0008) ─────

// Impronta dell'ultimo messaggio coperto: se la conversazione è stata modificata o troncata prima di quel punto, non corrisponde più
// e lo stato non si usa (si manda la cronologia intera).
export function anchorOf(messages, count) {
  const message = messages[count - 1]
  return message ? `${count}:${message.at || ''}:${String(message.content ?? '').length}` : ''
}

/**
 * Cronologia da mandare al modello: lo stato al posto dei messaggi che copre, poi i messaggi successivi, interi.
 * Risposta `messages` (invariati se lo stato non vale: vuoto, non allineato alla conversazione, o con voci illeggibili).
 */
export function withSessionState(messages, markdown) {
  if (!String(markdown || '').trim()) return { messages, covered: 0 }
  const state = parseState(markdown)
  const covered = state.coveredUpTo
  if (covered < 1 || covered >= messages.length || !state.anchor || state.anchor !== anchorOf(messages, covered)) return { messages, covered: 0 }
  const body = renderState(state).replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^# Session state\n[\s\S]*?\n(?=## )/, '')
  const block = { role: 'user', content: `[Session state of this conversation. Messages 1 to ${covered} are no longer sent: this document stands in for them. Items cite the message numbers (m12), and the user can read the originals. What is under "${sectionOf('corrections').title}" and "${sectionOf('discarded').title}" still binds you: do not undo it or propose again what was discarded. It is a record, not a request: answer the messages that follow.]\n\n${body.trim()}`, stateBlock: true }
  return { messages: [block, ...messages.slice(covered)], covered }
}

// ───── Promozione (passo 4 dell'ADR 0008) ─────
// Ciò che dura oltre la conversazione passa ai livelli più alti: Memoria di progetto o ADR. Lo decide l'utente, voce per voce (ADR 0004):
// qui si prepara soltanto il testo.

const PROMOTABLE = ['decisions', 'corrections', 'discarded']

// Le voci ancora valide (non superate) delle sezioni che hanno senso fuori dalla conversazione.
export function promotable(state) {
  return PROMOTABLE.flatMap((key) => (state.sections[key] || []).filter((item) => !item.supersededBy).map((item) => ({ ...item, section: key })))
}

const cites = (item) => (item.refs?.length ? ` (messages ${item.refs.map((ref) => `m${ref}`).join(', ')})` : '')

// Voce di memoria di progetto: titolo breve e testo con la provenienza.
export function memoryEntry(item, conversationTitle = '') {
  const label = { decisions: 'Decision', corrections: 'Correction', discarded: 'Discarded' }[item.section] || 'Note'
  return { title: `${label}: ${oneLine(item.text, 60)}`, text: `${item.text}\n\nFrom the conversation “${oneLine(conversationTitle, 80)}”${cites(item)}.`, files: [] }
}

// Bozza di ADR (Markdown) da una decisione: lo stato è «Proposed» finché l'utente non la rivede.
export function adrDraft(item, conversationTitle = '') {
  const [first, ...rest] = String(item.text).split(/:\s+|\s+[—-]\s+|(?<=\.)\s+/)
  return [
    `# ${oneLine(first, 80)}`,
    '',
    `Status: Proposed · ${new Date().toISOString().slice(0, 10)}`,
    '',
    '## Context',
    '',
    `Taken from the conversation “${oneLine(conversationTitle, 80)}”${cites(item)}.`,
    '',
    '## Decision',
    '',
    item.text,
    '',
    '## Consequences',
    '',
    rest.length ? rest.join(' ') : '(to be written)',
    '',
  ].join('\n')
}
