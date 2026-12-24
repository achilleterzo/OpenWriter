const test = require('node:test')
const assert = require('node:assert/strict')
const load = () => import('../src/lib/rejectedEdits.js')

const memory = () => { const values = new Map(); return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) } }

test('rifiuti: si ricordano per documento, senza doppioni, e sopravvivono a un nuovo archivio sullo stesso supporto', async () => {
  const { createRejectedEdits } = await load()
  const storage = memory()
  const first = createRejectedEdits(storage)
  first.add('a.md', { before: 'testo originale', after: 'testo proposto' })
  first.add('a.md', { before: 'testo originale', after: 'testo proposto' })
  first.add('b.md', { before: 'x', after: 'y' })
  first.add('a.md', { before: 'uguale', after: 'uguale' })
  assert.equal(first.list('a.md').length, 1)
  const second = createRejectedEdits(storage)
  assert.deepEqual(second.list('a.md').map((item) => item.after), ['testo proposto'])
  second.clear('a.md')
  assert.deepEqual(createRejectedEdits(storage).list('a.md'), [])
})

test('rifiuti: passati 30 giorni si dimenticano', async () => {
  const { createRejectedEdits } = await load()
  let clock = 1_000_000
  const edits = createRejectedEdits(null, 'k', () => clock)
  edits.add('a.md', { before: 'prima', after: 'dopo' })
  clock += 31 * 24 * 3600 * 1000
  assert.deepEqual(edits.list('a.md'), [])
})

test('rifiuti: rifare la stessa modifica (anche con Markdown e maiuscole diverse) è un conflitto; una diversa no', async () => {
  const { conflictWith } = await load()
  const list = [{ before: 'Il gatto dorme sul divano.', after: 'Il gatto riposa tranquillo sul divano.', at: 1 }]
  const current = 'Il gatto dorme sul divano.'
  assert.ok(conflictWith(list, { find: 'Il gatto dorme sul divano.', replacement: 'Il gatto riposa tranquillo sul divano.', current }))
  assert.ok(conflictWith(list, { find: 'Il gatto dorme sul divano.', replacement: '**Il gatto** riposa tranquillo sul divano.', current }))
  assert.ok(conflictWith(list, { replacement: 'Prologo.\n\nIl gatto riposa tranquillo sul divano.\n\nEpilogo.', current }))
  assert.equal(conflictWith(list, { find: 'Il gatto dorme sul divano.', replacement: 'Il gatto sonnecchia vicino alla finestra.', current }), null)
  // se il documento contiene già quel testo (l'utente l'ha scritto lui) non c'è nulla da impedire
  assert.equal(conflictWith(list, { replacement: 'Il gatto riposa tranquillo sul divano.', current: 'Il gatto riposa tranquillo sul divano.' }), null)
})

test('rifiuti: un\'aggiunta rifiutata non si ripropone, e un\'aggiunta qualsiasi non fa scattare la regola delle cancellazioni', async () => {
  const { conflictWith } = await load()
  const list = [{ before: '', after: 'Paragrafo aggiunto dall\'assistente.', at: 1 }, { before: 'Paragrafo che l\'assistente voleva togliere.', after: '', at: 2 }]
  const current = 'Testo. Paragrafo che l\'assistente voleva togliere.'
  assert.ok(conflictWith(list, { replacement: 'Paragrafo aggiunto dall\'assistente.', insert: true, current }))
  assert.equal(conflictWith(list, { replacement: 'Un altro paragrafo nuovo, del tutto diverso.', insert: true, current }), null)
})

test('rifiuti: una cancellazione rifiutata non si rifà, né da sola né riscrivendo il documento', async () => {
  const { conflictWith } = await load()
  const list = [{ before: 'Paragrafo che l\'assistente voleva togliere.', after: '', at: 2 }]
  const current = 'Testo. Paragrafo che l\'assistente voleva togliere. Fine.'
  assert.ok(conflictWith(list, { find: 'Paragrafo che l\'assistente voleva togliere.', replacement: '', current }))
  assert.ok(conflictWith(list, { replacement: 'Testo. Fine.', current }))
  assert.equal(conflictWith(list, { find: 'Fine.', replacement: 'Finale.', current }), null)
})

test('rifiuti: testi troppo corti per riconoscerli non bloccano nulla', async () => {
  const { conflictWith } = await load()
  assert.equal(conflictWith([{ before: 'a', after: 'b', at: 1 }], { find: 'a', replacement: 'b', current: 'a' }), null)
})

test('rifiuti: la nota per l\'assistente dice cosa è stato rifiutato e cosa è rimasto', async () => {
  const { rejectionsNote } = await load()
  assert.equal(rejectionsNote('doc', []), '')
  const note = rejectionsNote('Capitolo 1', [{ before: 'originale', after: 'proposta', at: 1 }, { before: 'tolto', after: '', at: 2 }])
  assert.match(note, /Capitolo 1/)
  assert.match(note, /Rejected: """proposta""" \(the text stays as: """originale"""\)/)
  assert.match(note, /Rejected the removal of: """tolto"""/)
})

// ---- il plugin delle revisioni segnala i rifiuti (Rifiuta e Rifiuta tutto), non quelli delle modifiche arrivate dal disco ----
const withReview = async (texts) => {
  const { Schema } = await import('@tiptap/pm/model')
  const { EditorState } = await import('@tiptap/pm/state')
  const pending = await import('../src/lib/pendingChangesExtension.js')
  const schema = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*', toDOM: () => ['p', 0] }, text: {} } })
  const reported = []
  const plugins = pending.PendingChanges.config.addProseMirrorPlugins.call({ options: { ...pending.PendingChanges.config.addOptions(), onReject: (edit) => reported.push(edit) } })
  const doc = schema.node('doc', null, texts.map((text) => schema.node('paragraph', null, [schema.text(text)])))
  const editor = { state: EditorState.create({ schema, doc, plugins }), view: { dom: {}, get state() { return editor.state }, dispatch(tr) { editor.state = editor.state.apply(tr) } } }
  plugins[0].spec.view(editor.view)
  const replace = (index, text, source) => pending.trackEdit(editor, () => {
    let position = 0
    editor.state.doc.forEach((node, offset, i) => { if (i === index) position = offset })
    const node = editor.state.doc.child(index)
    editor.view.dispatch(editor.state.tr.replaceWith(position + 1, position + node.nodeSize - 1, schema.text(text)))
  }, source ? { source } : {})
  return { editor, pending, reported, replace }
}

test('rifiuti: Rifiuta tutto segnala il testo rifiutato e quello tornato', async () => {
  const { editor, pending, reported, replace } = await withReview(['uno', 'due originale', 'tre'])
  replace(1, 'due proposto')
  pending.rejectAll(editor)
  assert.deepEqual(reported, [{ before: 'due originale', after: 'due proposto' }])
})

test('rifiuti: una modifica arrivata dal disco rifiutata non si ricorda come rifiuto dell\'assistente', async () => {
  const { editor, pending, reported, replace } = await withReview(['uno', 'due originale', 'tre'])
  replace(1, 'due dal disco', 'external')
  pending.rejectAll(editor)
  assert.deepEqual(reported, [])
})
