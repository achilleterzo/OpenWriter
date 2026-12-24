const test = require('node:test')
const assert = require('node:assert/strict')

const load = () => import('../src/lib/sessionState.js')

// Una conversazione finta: `turns` scambi utente/assistente, ognuno con testo abbastanza lungo da superare la soglia.
function conversation(turns, filler = 400) {
  const messages = []
  for (let turn = 1; turn <= turns; turn += 1) {
    messages.push({ role: 'user', content: `Richiesta ${turn}: ${'x'.repeat(filler)}` })
    messages.push({ role: 'assistant', content: `Risposta ${turn}: ${'y'.repeat(filler)}` })
  }
  return messages
}

test('renderState e parseState sono una coppia: ciò che si scrive si rilegge, anche con voci superate', async () => {
  const { emptyState, renderState, parseState } = await load()
  const state = emptyState()
  state.coveredUpTo = 12
  state.updatedAt = '2026-12-15T10:00:00.000Z'
  state.model = 'ollama-cloud/qwen3:8b'
  state.original = 'Scrivi la guida\ne tienila breve'
  state.sections.decisions.push({ id: 'D1', text: 'Usare Markdown: è il formato nativo', refs: [3, 5], supersededBy: 'D2' }, { id: 'D2', text: 'Usare Markdown con front matter', refs: [9], supersededBy: null })
  state.sections.corrections.push({ id: 'C1', text: 'L\'utente: "no, non tradurre i titoli"', refs: [7], supersededBy: null })
  const read = parseState(renderState(state))
  assert.equal(read.coveredUpTo, 12)
  assert.equal(read.model, 'ollama-cloud/qwen3:8b', 'i due punti nel nome del modello non rompono la lettura')
  assert.equal(read.original, 'Scrivi la guida\ne tienila breve')
  assert.deepEqual(read.sections.decisions, state.sections.decisions)
  assert.deepEqual(read.sections.corrections, state.sections.corrections)
})

test('parseState tollera un file modificato a mano e uno vuoto', async () => {
  const { parseState } = await load()
  const empty = parseState('')
  assert.equal(empty.coveredUpTo, 0)
  assert.deepEqual(empty.sections.decisions, [])
  const edited = parseState('---\ncoveredUpTo: 4\n---\n\n# Session state\n\nPrefazione scritta dall\'utente.\n\n## Decisions and their reasons\n\nuna riga qualsiasi\n- **D3** voce rimasta _(m2)_\n- non una voce\n')
  assert.equal(edited.coveredUpTo, 4)
  assert.deepEqual(edited.sections.decisions, [{ id: 'D3', text: 'voce rimasta', refs: [2], supersededBy: null }])
})

test('applyPatch: add, update, close e supersede; le voci nuove citano i messaggi', async () => {
  const { emptyState, applyPatch } = await load()
  let state = emptyState()
  let result = applyPatch(state, { ops: [
    { op: 'add', section: 'decisions', text: 'Scelta A perché più semplice', refs: [2, 'm4'] },
    { op: 'add', section: 'pending', text: 'Scrivere il capitolo 2', refs: [4] },
    { op: 'add', section: 'done', text: 'Senza riferimenti', refs: [] },
    { op: 'add', section: 'done', text: 'Riferimento a un messaggio che non esiste', refs: [99] },
    { op: 'add', section: 'inventata', text: 'x', refs: [1] },
  ] }, { messageCount: 10 })
  state = result.state
  assert.equal(result.applied, 2)
  assert.equal(result.rejected.length, 3)
  assert.deepEqual(state.sections.decisions[0], { id: 'D1', text: 'Scelta A perché più semplice', refs: [2, 4], supersededBy: null })

  result = applyPatch(state, { ops: [
    { op: 'update', section: 'decisions', id: 'D1', text: 'Scelta A perché più semplice e già testata', refs: [6] },
    { op: 'close', section: 'pending', id: 'P1' },
    { op: 'supersede', section: 'decisions', id: 'D1', text: 'Scelta B al posto di A', refs: [8] },
  ] }, { messageCount: 10 })
  state = result.state
  assert.equal(result.applied, 3)
  assert.deepEqual(state.sections.pending, [])
  assert.equal(state.sections.decisions[0].supersededBy, 'D2', 'la voce vecchia resta e rimanda alla nuova')
  assert.equal(state.sections.decisions[0].text, 'Scelta A perché più semplice e già testata')
  assert.deepEqual(state.sections.decisions[0].refs, [2, 4, 6])
  assert.equal(state.sections.decisions[1].id, 'D2')
  // Una voce già superata non si supera né si aggiorna di nuovo.
  const again = applyPatch(state, { ops: [{ op: 'supersede', section: 'decisions', id: 'D1', text: 'ancora', refs: [9] }, { op: 'update', section: 'decisions', id: 'D1', text: 'ancora', refs: [9] }] }, { messageCount: 10 })
  assert.equal(again.applied, 0)
})

test('le sezioni protette non si cancellano né si riscrivono, solo si superano', async () => {
  const { emptyState, applyPatch } = await load()
  let state = emptyState()
  state = applyPatch(state, { ops: [
    { op: 'add', section: 'corrections', text: 'L\'utente: "non tradurre i titoli"', refs: [3] },
    { op: 'add', section: 'discarded', text: 'Scartata la tabella: l\'utente la trova illeggibile', refs: [5] },
  ] }, { messageCount: 10 }).state
  const attack = applyPatch(state, { ops: [
    { op: 'update', section: 'corrections', id: 'C1', text: 'riscritta', refs: [6] },
    { op: 'close', section: 'corrections', id: 'C1' },
    { op: 'close', section: 'discarded', id: 'X1' },
    { op: 'remove', section: 'corrections', id: 'C1' },
  ] }, { messageCount: 10 })
  assert.equal(attack.applied, 0)
  assert.equal(attack.rejected.length, 4)
  assert.equal(attack.state.sections.corrections[0].text, 'L\'utente: "non tradurre i titoli"')
  const supersede = applyPatch(state, { ops: [{ op: 'supersede', section: 'corrections', id: 'C1', text: 'L\'utente: "i titoli ora vanno tradotti"', refs: [9] }] }, { messageCount: 10 })
  assert.equal(supersede.applied, 1)
  assert.equal(supersede.state.sections.corrections.length, 2, 'la correzione vecchia resta, barrata')
  assert.equal(supersede.state.sections.corrections[0].supersededBy, 'C2')
})

test('parsePatch legge il JSON anche in un blocco di codice o con testo intorno', async () => {
  const { parsePatch } = await load()
  assert.deepEqual(parsePatch('{"ops":[]}'), { ops: [] })
  assert.equal(parsePatch('Ecco il patch:\n```json\n{"ops":[{"op":"add"}]}\n```\nFatto.').ops.length, 1)
  assert.equal(parsePatch('Certo! {"ops":[{"op":"add"}]} spero basti').ops.length, 1)
  assert.equal(parsePatch('niente JSON'), null)
  assert.equal(parsePatch('{"altro":1}'), null)
  assert.equal(parsePatch(''), null)
})

test('pickWindow: copre solo ciò che sta prima degli ultimi turni, sopra la soglia', async () => {
  const { emptyState, pickWindow, KEEP_RECENT_USER_TURNS } = await load()
  const state = emptyState()
  // Troppo poco: sotto la soglia, o tutto dentro i turni recenti.
  assert.equal(pickWindow(conversation(3), state), null)
  assert.equal(pickWindow(conversation(KEEP_RECENT_USER_TURNS), state), null)
  assert.equal(pickWindow(conversation(KEEP_RECENT_USER_TURNS + 1, 50), state), null, 'sotto la soglia di caratteri')
  const messages = conversation(30)
  const window = pickWindow(messages, state)
  assert.ok(window)
  assert.equal(window.from, 0)
  // Gli ultimi sei turni dell'utente restano fuori.
  const recentStart = messages.length - KEEP_RECENT_USER_TURNS * 2
  assert.ok(window.to <= recentStart)
  assert.ok(window.lines[0].startsWith('[m1] USER:'))
  // Un secondo giro parte da dove era arrivato il primo.
  const second = pickWindow(messages, { ...state, coveredUpTo: window.to })
  assert.ok(!second || second.from === window.to)
})

test('transcriptLine: i risultati degli strumenti si accorciano, le chiamate si riassumono, gli errori si vedono', async () => {
  const { transcriptLine } = await load()
  assert.match(transcriptLine({ role: 'tool', name: 'read_file', content: 'z'.repeat(5000) }, 7), /^\[m7\] TOOL RESULT read_file: z{300}$/)
  assert.match(transcriptLine({ role: 'assistant', content: 'testo', toolCall: { name: 'replace_text', arguments: { find: 'a', replace: 'b' } } }, 8), /^\[m8\] ASSISTANT called replace_text\(/)
  assert.match(transcriptLine({ role: 'assistant', content: 'boom', error: true }, 9), /^\[m9\] ERROR: boom/)
  assert.equal(transcriptLine({ role: 'assistant', content: 'Ciao <next_prompt>Fai altro</next_prompt>' }, 2), '[m2] ASSISTANT: Ciao')
})

test('compactSession: integra lo stato precedente invece di riscriverlo, e correzioni e scarti sopravvivono ai giri', async () => {
  const { compactSession, parseState } = await load()
  const messages = conversation(40)
  messages[4] = { role: 'user', content: 'No, non tradurre i titoli: lasciali in inglese.' }
  messages[8] = { role: 'user', content: 'Scarta la tabella, preferisco un elenco.' }
  const asked = []
  const patches = [
    { ops: [
      { op: 'add', section: 'goal', text: 'Scrivere la guida utente', refs: [1] },
      { op: 'add', section: 'corrections', text: 'L\'utente: "non tradurre i titoli: lasciali in inglese"', refs: [5] },
      { op: 'add', section: 'discarded', text: 'Tabella scartata: l\'utente preferisce un elenco', refs: [9] },
    ] },
    { ops: [{ op: 'add', section: 'done', text: 'Capitolo 1 scritto', refs: [30] }, { op: 'update', section: 'corrections', id: 'C1', text: 'cancellata', refs: [31] }] },
  ]
  const ask = async (prompt) => { asked.push(prompt); return JSON.stringify(patches[asked.length - 1]) }
  const first = await compactSession({ messages, ask, model: 'prova/modello', now: () => '2026-12-15T10:00:00.000Z' })
  assert.ok(first && !first.failed)
  assert.equal(first.applied, 3)
  const state = parseState(first.markdown)
  assert.equal(state.coveredUpTo, first.covered)
  assert.equal(state.model, 'prova/modello')
  assert.match(state.original, /^Richiesta 1: x+$/, 'la richiesta originale la mette il codice, non il modello')
  // Il primo prompt non aveva stato precedente da integrare; contiene i messaggi con i loro numeri.
  assert.match(asked[0][1].content, /\[m5\] USER: No, non tradurre i titoli/)

  // La conversazione prosegue: un secondo giro parte da dove era arrivato il primo e riceve lo stato precedente da integrare.
  const longer = [...messages, ...conversation(30)]
  const second = await compactSession({ messages: longer, markdown: first.markdown, ask, model: 'prova/modello' })
  assert.ok(second && !second.failed, 'il secondo giro ha materiale nuovo da coprire')
  assert.match(asked[1][1].content, /C1\*\* L'utente: "non tradurre i titoli: lasciali in inglese"/)
  assert.match(asked[1][1].content, new RegExp(`NEW MESSAGES \\(m${first.covered + 1} to m`), 'parte da dove era arrivato il primo')
  const after = parseState(second.markdown)
  assert.equal(after.sections.corrections[0].text, state.sections.corrections[0].text, 'la correzione non è stata riscritta')
  assert.equal(after.sections.discarded.length, 1)
  assert.equal(after.sections.done.length, 1, 'la voce nuova è stata integrata')
  assert.equal(second.rejected.length, 1, 'il tentativo di riscrivere una correzione è stato scartato e contato')
  assert.equal(after.lastRejected, 1)
  assert.ok(after.coveredUpTo > first.covered)
})

test('compactSession: sotto la soglia non chiama il modello; una risposta illeggibile non cambia nulla', async () => {
  const { compactSession } = await load()
  let calls = 0
  const ask = async () => { calls += 1; return 'non so' }
  assert.equal(await compactSession({ messages: conversation(3), ask }), null)
  assert.equal(calls, 0)
  const failed = await compactSession({ messages: conversation(30), ask })
  assert.deepEqual(failed, { failed: 'unreadable' })
  assert.equal(calls, 1)
})

test('chat-store: lo stato di sessione sta accanto alla conversazione, la segue nella copia e sparisce con lei', () => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const { createChatStore } = require('../electron/chat-store.cjs')
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-state-'))
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-state-b-'))
  try {
    const store = createChatStore({ getProjectPath: () => directory })
    const created = store.create({ title: 'prova', messages: [{ role: 'user', content: 'ciao' }] })
    assert.deepEqual({ exists: store.getState(created.id).exists, markdown: store.getState(created.id).markdown }, { exists: false, markdown: '' })
    store.setState(created.id, '# Stato\n')
    assert.equal(store.getState(created.id).markdown, '# Stato\n')
    assert.ok(store.getState(created.id).path.endsWith(`${created.id}.state.md`))
    assert.ok(!store.list().some((item) => String(item.id).includes('state')), 'lo stato non compare tra le conversazioni')
    store.copyTo(created.id, other)
    assert.equal(fs.readFileSync(path.join(other, '.ow', 'chat', `${created.id}.state.md`), 'utf8'), '# Stato\n')
    assert.throws(() => store.setState('inesistente', 'x'))
    store.remove(created.id)
    assert.equal(store.getState(created.id).exists, false)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
    fs.rmSync(other, { recursive: true, force: true })
  }
})

test('withSessionState: lo stato prende il posto dei messaggi coperti solo se è allineato alla conversazione', async () => {
  const { compactSession, withSessionState } = await load()
  const messages = conversation(40).map((message, index) => ({ ...message, at: `2026-12-15T10:${String(index % 60).padStart(2, '0')}:00.000Z` }))
  const ask = async () => JSON.stringify({ ops: [{ op: 'add', section: 'corrections', text: 'L\'utente: "non tradurre i titoli"', refs: [3] }] })
  const result = await compactSession({ messages, ask })
  assert.ok(result && !result.failed)

  const used = withSessionState(messages, result.markdown)
  assert.equal(used.covered, result.covered)
  assert.equal(used.messages.length, messages.length - result.covered + 1)
  assert.equal(used.messages[0].role, 'user')
  assert.match(used.messages[0].content, /Session state of this conversation\. Messages 1 to \d+ are no longer sent/)
  assert.match(used.messages[0].content, /non tradurre i titoli/)
  assert.ok(!used.messages[0].content.includes('coveredUpTo'), 'senza front matter')
  assert.deepEqual(used.messages.slice(1), messages.slice(result.covered), 'i messaggi dopo la copertura restano interi')

  // La conversazione è cambiata prima del punto coperto (messaggio modificato, o troncata): lo stato non vale più.
  const edited = messages.map((message, index) => (index === result.covered - 1 ? { ...message, content: `${message.content}!` } : message))
  assert.equal(withSessionState(edited, result.markdown).covered, 0)
  assert.equal(withSessionState(messages.slice(0, result.covered), result.markdown).covered, 0)
  assert.equal(withSessionState(messages, '').covered, 0)
  assert.equal(withSessionState(messages, result.markdown.replace(/^anchor:.*$/m, 'anchor: ')).covered, 0)
})

test('promozione: solo le voci valide di decisioni, correzioni e scarti; memoria e bozza di ADR portano la provenienza', async () => {
  const { emptyState, promotable, memoryEntry, adrDraft } = await load()
  const state = emptyState()
  state.sections.decisions.push({ id: 'D1', text: 'Vecchia scelta', refs: [2], supersededBy: 'D2' }, { id: 'D2', text: 'Usare Markdown: è il formato nativo. Niente database.', refs: [5, 6], supersededBy: null })
  state.sections.corrections.push({ id: 'C1', text: 'L\'utente: "non tradurre i titoli"', refs: [3], supersededBy: null })
  state.sections.done.push({ id: 'O1', text: 'fatto', refs: [4], supersededBy: null })
  const items = promotable(state)
  assert.deepEqual(items.map((item) => item.id), ['D2', 'C1'])
  const memory = memoryEntry(items[1], 'Guida')
  assert.match(memory.title, /^Correction: /)
  assert.match(memory.text, /“Guida” \(messages m3\)/)
  const adr = adrDraft(items[0], 'Guida')
  assert.match(adr, /^# Usare Markdown\n/)
  assert.match(adr, /Status: Proposed/)
  assert.match(adr, /m5, m6/)
  assert.match(adr, /Niente database\./)
})

test('pickWindow: la finestra non si ferma mai in mezzo a un giro con strumenti', async () => {
  const { emptyState, pickWindow, withSessionState, compactSession } = await load()
  // Giri lunghi: utente, chiamata, risultato, chiamata, risultato, risposta. Il tetto di caratteri cade in mezzo a uno di essi.
  const messages = []
  for (let turn = 0; turn < 40; turn += 1) {
    messages.push({ role: 'user', content: `Richiesta ${turn} ${'x'.repeat(300)}`, at: `t${messages.length}` })
    for (let call = 0; call < 2; call += 1) {
      messages.push({ role: 'assistant', content: 'chiamo', toolCall: { name: 'read_file', arguments: { path: 'a.md' } }, at: `t${messages.length}` })
      messages.push({ role: 'tool', name: 'read_file', content: 'z'.repeat(1000), at: `t${messages.length}` })
    }
    messages.push({ role: 'assistant', content: `Risposta ${turn} ${'y'.repeat(300)}`, at: `t${messages.length}` })
  }
  const window = pickWindow(messages, emptyState())
  assert.ok(window)
  assert.equal(messages[window.to].role, 'user', 'il primo messaggio non coperto è dell\'utente')
  assert.equal(window.lines.length, window.to - window.from)
  const result = await compactSession({ messages, ask: async () => '{"ops":[]}' })
  const used = withSessionState(messages, result.markdown)
  assert.equal(used.messages[1].role, 'user', 'dopo lo stato si riparte da un messaggio dell\'utente, mai da un risultato di strumento')
})
