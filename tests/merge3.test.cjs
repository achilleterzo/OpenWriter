const test = require('node:test')
const assert = require('node:assert/strict')
const load = () => import('../src/lib/merge3.js')
const blocks = (text) => text.split(' ').filter(Boolean)

test('merge3: editor e disco uguali, niente da fondere', async () => {
  const { merge3 } = await load()
  const result = merge3(blocks('a b c'), blocks('a x c'), blocks('a x c'))
  assert.equal(result.identical, true)
  assert.deepEqual(result.merged, ['a', 'x', 'c'])
})

test('merge3: modifiche in punti diversi si fondono senza conflitti', async () => {
  const { merge3 } = await load()
  // l'editor cambia b, il disco cambia d: in mezzo c resta uguale
  const result = merge3(blocks('a b c d e'), blocks('a B c d e'), blocks('a b c D e'))
  assert.deepEqual(result.merged, ['a', 'B', 'c', 'D', 'e'])
  assert.deepEqual(result.conflicts, [])
  assert.equal(result.fromTheirs.length, 1)
  assert.deepEqual(result.fromTheirs[0].theirs, ['D'])
  assert.deepEqual(result.fromTheirs[0].base, ['d'])
})

test('merge3: aggiunte e cancellazioni sul disco entrano, quelle dell\'editor restano', async () => {
  const { merge3 } = await load()
  // l'editor aggiunge in testa, il disco toglie b e aggiunge in coda
  const result = merge3(blocks('a b c d'), blocks('nuovo-editor a b c d'), blocks('a c d z'))
  assert.deepEqual(result.merged, ['nuovo-editor', 'a', 'c', 'd', 'z'])
  assert.deepEqual(result.conflicts, [])
})

test('merge3: due aggiunte nello stesso punto diverse sono un conflitto: l\'editor tiene la sua e la sua versione del disco è riportata', async () => {
  const { merge3 } = await load()
  const result = merge3(blocks('a b'), blocks('a b editor'), blocks('a b disco'))
  assert.deepEqual(result.merged, ['a', 'b', 'editor'])
  assert.deepEqual(result.conflicts[0].theirs, ['disco'])
})

test('merge3: lo stesso tratto cambiato in modo diverso è un conflitto e l\'editor tiene la sua versione', async () => {
  const { merge3 } = await load()
  const result = merge3(blocks('a b c'), blocks('a EDITOR c'), blocks('a DISCO c'))
  assert.deepEqual(result.merged, ['a', 'EDITOR', 'c'])
  assert.equal(result.conflicts.length, 1)
  const [conflict] = result.conflicts
  assert.deepEqual([conflict.from, conflict.to], [1, 2])
  assert.deepEqual(conflict.base, ['b'])
  assert.deepEqual(conflict.mine, ['EDITOR'])
  assert.deepEqual(conflict.theirs, ['DISCO'])
})

test('merge3: lo stesso cambiamento fatto da entrambe le parti non è un conflitto', async () => {
  const { merge3 } = await load()
  const result = merge3(blocks('a b c'), blocks('a X c'), blocks('a X c d'))
  assert.deepEqual(result.merged, ['a', 'X', 'c', 'd'])
  assert.deepEqual(result.conflicts, [])
})

test('merge3: l\'editor toglie un blocco che il disco cambia, è un conflitto con intervallo vuoto', async () => {
  const { merge3 } = await load()
  const result = merge3(blocks('a b c'), blocks('a c'), blocks('a B c'))
  assert.deepEqual(result.merged, ['a', 'c'])
  assert.equal(result.conflicts.length, 1)
  assert.deepEqual([result.conflicts[0].from, result.conflicts[0].to], [1, 1])
  assert.deepEqual(result.conflicts[0].theirs, ['B'])
})

test('merge3: due tratti cambiati senza un blocco uguale in mezzo contano come un conflitto solo', async () => {
  const { merge3 } = await load()
  const result = merge3(blocks('a b c d'), blocks('a B c d'), blocks('a b C d'))
  assert.equal(result.conflicts.length, 1)
  assert.deepEqual(result.merged, ['a', 'B', 'c', 'd'])
})

test('merge3: documento aggiunto da zero sul disco o nell\'editor', async () => {
  const { merge3 } = await load()
  assert.deepEqual(merge3([], ['a'], []).merged, ['a'])
  assert.deepEqual(merge3([], [], ['a']).merged, ['a'])
  assert.equal(merge3([], ['x'], ['y']).conflicts.length, 1)
})

test('merge3: un confronto personalizzato (come node.eq) decide cosa è uguale', async () => {
  const { merge3 } = await load()
  const equal = (left, right) => left.text === right.text
  const item = (text, id) => ({ text, id })
  const result = merge3([item('a', 1), item('b', 1)], [item('a', 2), item('B', 2)], [item('a', 3), item('b', 3)], equal)
  assert.deepEqual(result.merged.map((entry) => entry.text), ['a', 'B'])
  assert.deepEqual(result.conflicts, [])
})

test('merge3: documenti grandi con molte modifiche sparse restano veloci', async () => {
  const { merge3 } = await load()
  const base = Array.from({ length: 3000 }, (_, index) => `p${index}`)
  const mine = base.slice(); const theirs = base.slice()
  for (let i = 0; i < 3000; i += 100) mine[i] = `mine${i}`
  for (let i = 50; i < 3000; i += 100) theirs[i] = `theirs${i}`
  const started = Date.now()
  const result = merge3(base, mine, theirs)
  assert.ok(Date.now() - started < 2000)
  assert.deepEqual(result.conflicts, [])
  assert.equal(result.merged.length, 3000)
  assert.equal(result.merged[0], 'mine0')
  assert.equal(result.merged[50], 'theirs50')
})
