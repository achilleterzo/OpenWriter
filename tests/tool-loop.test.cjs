const test = require('node:test')
const assert = require('node:assert/strict')
const load = () => import('../src/lib/toolLoop.js')

const general = { toolReasoning: 'reduced', maxToolSteps: 30, autoContinue: true, autoContinueSeconds: 20 }

test('passaggi: senza scelte del progetto valgono quelle generali, altrimenti quelle del progetto (anche "spento")', async () => {
  const { resolveToolLoop } = await load()
  assert.deepEqual(resolveToolLoop(general, { toolReasoning: '', maxToolSteps: '', autoContinue: '', autoContinueSeconds: '' }), general)
  assert.deepEqual(resolveToolLoop(general, { toolReasoning: 'none', maxToolSteps: 5, autoContinue: 'off', autoContinueSeconds: 60 }), { toolReasoning: 'none', maxToolSteps: 5, autoContinue: false, autoContinueSeconds: 60 })
})

test('passaggi: scegliere il valore generale toglie la scelta del progetto', async () => {
  const { toolLoopChoice } = await load()
  assert.equal(toolLoopChoice(general, 'maxToolSteps', 30), '')
  assert.equal(toolLoopChoice(general, 'maxToolSteps', 10), 10)
  assert.equal(toolLoopChoice(general, 'autoContinue', true), '')
  assert.equal(toolLoopChoice(general, 'autoContinue', false), 'off')
})
