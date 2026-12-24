const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createChatStore } = require('../electron/chat-store.cjs')

// `cached` = token d'ingresso letti dalla cache del prompt. Assente vuol dire «il provider non lo riporta», che non è zero.

test('addUsage: i token in cache si sommano solo se qualcuno li ha riportati', async () => {
  const { addUsage, totalUsage, cachedShare } = await import('../src/lib/chatAttachments.js')
  assert.deepEqual(addUsage({ input: 0, output: 0 }, { input: 100, output: 10 }), { input: 100, output: 10 })
  const first = addUsage({ input: 0, output: 0 }, { input: 1000, output: 50, cached: 800 })
  assert.deepEqual(first, { input: 1000, output: 50, cached: 800 })
  // Un evento senza `cached` non cancella quello che si sapeva.
  assert.deepEqual(addUsage(first, { input: 200, output: 5 }), { input: 1200, output: 55, cached: 800 })
  // Zero riportato è zero noto, diverso da assente.
  assert.deepEqual(addUsage({ input: 0, output: 0 }, { input: 10, output: 1, cached: 0 }), { input: 10, output: 1, cached: 0 })

  const messages = [{ role: 'assistant', usage: { input: 1000, output: 50, cached: 600 } }, { role: 'assistant', usage: { input: 500, output: 20 } }, { role: 'user' }]
  assert.deepEqual(totalUsage(messages), { input: 1500, output: 70, cached: 600 })
  assert.deepEqual(totalUsage([{ role: 'assistant', usage: { input: 5, output: 1 } }]), { input: 5, output: 1 })

  assert.equal(cachedShare({ input: 1000, output: 5, cached: 800 }), 80)
  assert.equal(cachedShare({ input: 1000, output: 5, cached: 0 }), 0)
  assert.equal(cachedShare({ input: 1000, output: 5 }), null, 'non riportato: nessuna percentuale')
  assert.equal(cachedShare({ input: 0, output: 5, cached: 0 }), null)
  assert.equal(cachedShare({ input: 100, output: 1, cached: 500 }), 100, 'mai oltre il 100%')
})

test('chat-store: i token in cache sopravvivono al salvataggio, e se non ci sono non compaiono', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-usage-'))
  try {
    const store = createChatStore({ getProjectPath: () => directory })
    const created = store.create({ title: 'prova', messages: [{ role: 'user', content: 'ciao' }] })
    const saved = store.save({
      ...created,
      messages: [
        { role: 'user', content: 'ciao' },
        { role: 'assistant', content: 'a', usage: { input: 900, output: 40, cached: 700 } },
        { role: 'assistant', content: 'b', usage: { input: 300, output: 10 } },
        { role: 'assistant', content: 'c', usage: { input: 300, output: 10, cached: -5 } },
      ],
    })
    assert.deepEqual(saved.messages[1].usage, { input: 900, output: 40, cached: 700 })
    assert.deepEqual(saved.messages[2].usage, { input: 300, output: 10 })
    assert.deepEqual(saved.messages[3].usage, { input: 300, output: 10 }, 'un valore non valido si scarta')
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
