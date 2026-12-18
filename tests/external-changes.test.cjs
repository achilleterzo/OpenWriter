const test = require('node:test')
const assert = require('node:assert/strict')
const load = () => import('../src/lib/externalChanges.js')

// Un "editor" di prova: un Markdown è un blocco per riga non vuota; i nodi si confrontano per testo.
const node = (text) => ({ text, eq: (other) => other.text === text })
const document = (blocks) => ({ forEach: (callback) => blocks.forEach(callback) })
const editorOf = (current) => ({
  schema: { nodeFromJSON: (json) => document(json.blocks) },
  markdown: { parse: (markdown) => ({ blocks: markdown.split('\n').filter(Boolean).map(node) }) },
  state: { doc: document(current.split('\n').filter(Boolean).map(node)) },
})

test('modifica esterna: un\'editor con modifiche e un disco cambiato altrove si fondono per blocchi', async () => {
  const { mergeExternalChange } = await load()
  const result = mergeExternalChange(editorOf('a\nB\nc\nd'), 'a\nb\nc\nd', 'a\nb\nc\nD')
  assert.deepEqual(result.merged.map((item) => item.text), ['a', 'B', 'c', 'D'])
  assert.deepEqual(result.conflicts, [])
  assert.equal(result.fromTheirs.length, 1)
})

test('modifica esterna: lo stesso blocco cambiato da entrambe le parti è un conflitto', async () => {
  const { mergeExternalChange } = await load()
  const result = mergeExternalChange(editorOf('a\nEDITOR\nc'), 'a\nb\nc', 'a\nDISCO\nc')
  assert.equal(result.conflicts.length, 1)
  assert.deepEqual(result.conflicts[0].theirs.map((item) => item.text), ['DISCO'])
})

test('modifica esterna: senza base o con un testo non leggibile non si fonde (null)', async () => {
  const { mergeExternalChange } = await load()
  assert.equal(mergeExternalChange(editorOf('a'), undefined, 'a'), null)
  const broken = editorOf('a')
  broken.markdown.parse = () => { throw new Error('non leggibile') }
  const original = console.error
  console.error = () => {}
  try { assert.equal(mergeExternalChange(broken, 'a', 'b'), null) } finally { console.error = original }
})

// ---- applyExternalMerge, con ProseMirror vero (senza finestra: stato e transazioni non ne hanno bisogno) ----
const prosemirror = async () => {
  const { Schema } = await import('@tiptap/pm/model')
  const { EditorState } = await import('@tiptap/pm/state')
  const schema = new Schema({
    nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*', toDOM: () => ['p', 0] }, text: {} },
  })
  const document = (texts) => schema.node('doc', null, texts.map((text) => schema.node('paragraph', null, text ? [schema.text(text)] : [])))
  const makeEditor = (texts, plugins = []) => {
    const editor = { state: EditorState.create({ schema, doc: document(texts), plugins }), view: { dispatch(tr) { editor.state = editor.state.apply(tr) } } }
    return editor
  }
  const textsOf = (editor) => { const list = []; editor.state.doc.forEach((node) => list.push(node.textContent)); return list }
  return { makeEditor, textsOf, nodes: (texts) => { const list = []; document(texts).forEach((node) => list.push(node)); return list } }
}

test('applica la fusione: dal disco entrano i tratti nuovi, nei conflitti la versione del disco, il resto dell\'editor non si tocca', async () => {
  const { applyExternalMerge } = await load()
  const { merge3 } = await import('../src/lib/merge3.js')
  const { makeEditor, textsOf, nodes } = await prosemirror()
  // base a b c d e f; editor: a B c d e EDITOR; disco: a b c D e DISCO (i blocchi rimasti uguali separano i tratti)
  const editor = makeEditor(['a', 'B', 'c', 'd', 'e', 'EDITOR'])
  const result = merge3(nodes(['a', 'b', 'c', 'd', 'e', 'f']), nodes(['a', 'B', 'c', 'd', 'e', 'EDITOR']), nodes(['a', 'b', 'c', 'D', 'e', 'DISCO']), (left, right) => left.eq(right))
  const tracked = []
  const options = []
  const outcome = applyExternalMerge(editor, result, (target, edit, option) => { tracked.push(target); options.push(option); edit() })
  assert.deepEqual(outcome, { applied: 2, conflicts: 1 })
  assert.equal(tracked.length, 1, 'tutto in una sola modifica tracciata')
  assert.deepEqual(options, [{ source: 'external' }], 'le modifiche in sosta sono segnate come esterne')
  assert.deepEqual(textsOf(editor), ['a', 'B', 'c', 'D', 'e', 'DISCO'])
})

test('applica la fusione: blocchi tolti sul disco spariscono, aggiunti entrano, e senza differenze non si fa nulla', async () => {
  const { applyExternalMerge } = await load()
  const { merge3 } = await import('../src/lib/merge3.js')
  const { makeEditor, textsOf, nodes } = await prosemirror()
  const equal = (left, right) => left.eq(right)
  const editor = makeEditor(['a', 'b', 'c', 'd'])
  const result = merge3(nodes(['a', 'b', 'c', 'd']), nodes(['a', 'b', 'c', 'd']), nodes(['a', 'c', 'd', 'nuovo']), equal)
  assert.deepEqual(applyExternalMerge(editor, result, (target, edit) => edit()), { applied: 2, conflicts: 0 })
  assert.deepEqual(textsOf(editor), ['a', 'c', 'd', 'nuovo'])
  const still = makeEditor(['x'])
  assert.deepEqual(applyExternalMerge(still, merge3(nodes(['x']), nodes(['x']), nodes(['x']), equal), () => { throw new Error('non va chiamata') }), { applied: 0, conflicts: 0 })
})

test('applica la fusione: se la modifica non si può applicare l\'editor resta com\'era e la risposta è null', async () => {
  const { applyExternalMerge } = await load()
  const { merge3 } = await import('../src/lib/merge3.js')
  const { makeEditor, textsOf, nodes } = await prosemirror()
  const editor = makeEditor(['a', 'b'])
  const result = merge3(nodes(['a', 'b']), nodes(['a', 'b']), nodes(['a', 'B']), (left, right) => left.eq(right))
  const original = console.error
  console.error = () => {}
  try { assert.equal(applyExternalMerge(editor, result, () => { throw new Error('rotta') }), null) } finally { console.error = original }
  assert.deepEqual(textsOf(editor), ['a', 'b'])
})

test('applica la fusione: due paragrafi vicini cambiati in modo diverso (nessun blocco uguale in mezzo) sono un solo conflitto, con la versione del disco applicata', async () => {
  const { applyExternalMerge } = await load()
  const { merge3 } = await import('../src/lib/merge3.js')
  const { makeEditor, textsOf, nodes } = await prosemirror()
  const editor = makeEditor(['a', 'B', 'c', 'd'])
  const result = merge3(nodes(['a', 'b', 'c', 'd']), nodes(['a', 'B', 'c', 'd']), nodes(['a', 'b', 'C', 'd']), (left, right) => left.eq(right))
  assert.deepEqual(applyExternalMerge(editor, result, (target, edit) => edit()), { applied: 1, conflicts: 1 })
  assert.deepEqual(textsOf(editor), ['a', 'b', 'C', 'd'])
})

// ---- con il plugin delle revisioni vero ----
const withReview = async (texts) => {
  const pending = await import('../src/lib/pendingChangesExtension.js')
  const { merge3 } = await import('../src/lib/merge3.js')
  const { applyExternalMerge } = await load()
  const helpers = await prosemirror()
  const plugins = pending.PendingChanges.config.addProseMirrorPlugins.call({ options: pending.PendingChanges.config.addOptions() })
  const editor = helpers.makeEditor(texts, plugins)
  const equal = (left, right) => left.eq(right)
  // fonde il disco nell'editor come fa reloadChanged: base → editor → disco
  const arrive = (base, disk) => {
    const mine = []; editor.state.doc.forEach((node) => mine.push(node))
    return applyExternalMerge(editor, merge3(helpers.nodes(base), mine, helpers.nodes(disk), equal), pending.trackEdit)
  }
  // scrive a mano nel paragrafo `index` (come l'utente), senza passare dal tracciamento
  const type = (index, text) => {
    let position = 0
    editor.state.doc.forEach((node, offset, i) => { if (i === index) position = offset })
    const node = editor.state.doc.child(index)
    editor.view.dispatch(editor.state.tr.replaceWith(position + 1, position + node.nodeSize - 1, editor.state.schema.text(text)))
  }
  return { ...helpers, pending, editor, arrive, type }
}

test('revisioni: se tra due modifiche esterne l\'utente riscrive il paragrafo, Rifiuta riporta la sua ultima versione e non la prima', async () => {
  const { editor, arrive, type, textsOf, pending } = await withReview(['a', 'locale 1', 'b'])
  assert.equal(arrive(['a', 'base', 'b'], ['a', 'disco 1', 'b']).conflicts, 1)
  assert.deepEqual(textsOf(editor), ['a', 'disco 1', 'b'])
  type(1, 'locale 2')
  assert.equal(arrive(['a', 'disco 1', 'b'], ['a', 'disco 2', 'b']).conflicts, 1)
  assert.deepEqual(textsOf(editor), ['a', 'disco 2', 'b'])
  pending.rejectAll(editor)
  assert.deepEqual(textsOf(editor), ['a', 'locale 2', 'b'])
})

test('revisioni: senza scritture dell\'utente nel mezzo, Rifiuta riporta ancora la versione originale più vecchia', async () => {
  const { editor, arrive, textsOf, pending } = await withReview(['a', 'locale 1', 'b'])
  arrive(['a', 'base', 'b'], ['a', 'disco 1', 'b'])
  arrive(['a', 'disco 1', 'b'], ['a', 'disco 2', 'b'])
  assert.deepEqual(textsOf(editor), ['a', 'disco 2', 'b'])
  pending.rejectAll(editor)
  assert.deepEqual(textsOf(editor), ['a', 'locale 1', 'b'])
})

test('revisioni: due cambi lontani in un documento lungo restano due revisioni indipendenti', async () => {
  const texts = Array.from({ length: 1500 }, (_, index) => `p${index}`)
  const { editor, arrive, textsOf, pending } = await withReview(texts)
  const disk = texts.slice(); disk[0] = 'primo DISCO'; disk[1499] = 'ultimo DISCO'
  assert.equal(arrive(texts, disk).applied, 2)
  assert.equal(pending.getPending(editor.state).length, 2)
  const first = pending.getPending(editor.state)[0]
  editor.view.dispatch(editor.state.tr.setMeta(pending.pendingKey, { remove: [first.id] }))
  assert.equal(pending.getPending(editor.state).length, 1, 'se ne accetta una, l\'altra resta')
  assert.equal(textsOf(editor)[1499], 'ultimo DISCO')
})

test('revisioni: Rifiuta subito dopo un ritocco a mano di una modifica esterna non cancella ciò che l\'utente ha scritto', async () => {
  const { editor, arrive, type, textsOf, pending } = await withReview(['a', 'locale 1', 'b'])
  arrive(['a', 'base', 'b'], ['a', 'disco 1', 'b'])
  type(1, 'locale 2')
  pending.rejectAll(editor)
  assert.deepEqual(textsOf(editor), ['a', 'locale 2', 'b'])
  assert.equal(pending.getPending(editor.state).length, 0)
})

test('revisioni: senza ritocchi, Rifiuta di una modifica esterna rimette la versione locale di prima', async () => {
  const { editor, arrive, textsOf, pending } = await withReview(['a', 'locale 1', 'b'])
  arrive(['a', 'base', 'b'], ['a', 'disco 1', 'b'])
  pending.rejectAll(editor)
  assert.deepEqual(textsOf(editor), ['a', 'locale 1', 'b'])
})

test('revisioni: per una modifica dell\'assistente Rifiuta rimette sempre il testo di prima, anche dopo un ritocco a mano', async () => {
  const { editor, type, textsOf, pending } = await withReview(['a', 'originale', 'b'])
  pending.trackEdit(editor, () => {
    let position = 0
    editor.state.doc.forEach((node, offset, index) => { if (index === 1) position = offset })
    const node = editor.state.doc.child(1)
    editor.view.dispatch(editor.state.tr.replaceWith(position + 1, position + node.nodeSize - 1, editor.state.schema.text('proposta')))
  })
  type(1, 'proposta ritoccata')
  pending.rejectAll(editor)
  assert.deepEqual(textsOf(editor), ['a', 'originale', 'b'])
})
