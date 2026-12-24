const test = require('node:test')
const assert = require('node:assert/strict')

const load = () => import('../src/lib/chatCommands.js')

test('commandQuery: «/» all\'inizio, barre interne ammesse (spazi dei nomi), senza spazi né «//»', async () => {
  const { commandQuery } = await load()
  assert.equal(commandQuery('/'), '')
  assert.equal(commandQuery('/comp'), 'comp')
  assert.equal(commandQuery('/Action/Corr'), 'action/corr')
  assert.equal(commandQuery('/skill/stile/correggi'), 'skill/stile/correggi')
  assert.equal(commandQuery('//compact'), null, 'raddoppiata: è testo, non un comando')
  assert.equal(commandQuery('/riscrivi più formale'), null, 'con uno spazio il comando è finito')
  assert.equal(commandQuery('ciao /compact'), null)
  assert.equal(commandQuery(''), null)
})

test('buildCommands: nativi senza prefisso, azioni in action/, azioni di skill in skill/<skill>/<azione>', async () => {
  const { buildCommands } = await load()
  const list = buildCommands({
    system: [{ id: 'compact', name: 'compact', label: 'Compatta', description: 'x' }, { id: 'ai-check', name: 'ai-check', kind: 'insert', label: 'Verifica note', description: 'y' }],
    quickActions: [{ id: 'proofread', label: 'Correggi', prompt: 'Correggi il testo' }, { id: 'p1', label: 'Più breve', prompt: 'Accorcia', isProject: true }, { id: 'p2', label: 'Correggi', prompt: 'Altro' }],
    skills: [{ id: 's1', name: 'Stile Chiara', actions: [{ label: 'Correggi', prompt: 'Correggi nello stile' }, { label: 'Compact', prompt: 'x' }] }],
  })
  assert.deepEqual(list.map((command) => command.name), ['compact', 'ai-check', 'action/correggi', 'action/piu-breve', 'action/correggi-2', 'skill/stile-chiara/correggi', 'skill/stile-chiara/compact'])
  assert.deepEqual(list.map((command) => command.kind), ['command', 'insert', 'prompt', 'prompt', 'prompt', 'prompt', 'prompt'])
  assert.equal(list[3].source, 'project')
  assert.equal(list[5].source, 'skill')
  assert.equal(new Set(list.map((command) => command.id)).size, list.length)
  assert.ok(!list.some((command, index) => list.findIndex((other) => other.name === command.name) !== index), 'nessun nome doppio: un\'azione chiamata «Compact» non scavalca /compact')
  assert.deepEqual(buildCommands({ skills: [] }), [])
})

test('filterCommands: prima chi comincia così, poi chi lo contiene; i prefissi filtrano per famiglia', async () => {
  const { buildCommands, filterCommands } = await load()
  const list = buildCommands({
    system: [{ id: 'compact', name: 'compact', label: 'Compatta' }],
    quickActions: [{ id: 'a', label: 'Riscrivi', prompt: 'x' }, { id: 'b', label: 'Scrivi meglio', prompt: 'y' }],
    skills: [{ id: 's', name: 'Stile', actions: [{ label: 'Scrivi breve', prompt: 'z' }] }],
  })
  assert.equal(filterCommands(list, '').length, 4)
  assert.deepEqual(filterCommands(list, 'skill/').map((command) => command.name), ['skill/stile/scrivi-breve'])
  assert.deepEqual(filterCommands(list, 'action/').map((command) => command.name), ['action/riscrivi', 'action/scrivi-meglio'])
  assert.deepEqual(filterCommands(list, 'COMP').map((command) => command.name), ['compact'])
  assert.deepEqual(filterCommands(list, 'zzz'), [])
})

test('parseInsertedCommand: il comando e il contesto scritto dopo', async () => {
  const { parseInsertedCommand } = await load()
  const names = ['ai-check']
  assert.deepEqual(parseInsertedCommand('/ai-check', names), { name: 'ai-check', extra: '' })
  assert.deepEqual(parseInsertedCommand('/ai-check  controlla anche il capitolo 2\ne la bibliografia', names), { name: 'ai-check', extra: 'controlla anche il capitolo 2\ne la bibliografia' })
  assert.equal(parseInsertedCommand('/ai-checker', names), null)
  assert.equal(parseInsertedCommand('//ai-check', names), null)
  assert.equal(parseInsertedCommand('ciao /ai-check', names), null)
})
