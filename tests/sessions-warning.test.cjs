const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createSessionsStore } = require('../electron/sessions-store.cjs')
const { createSessionsWarning } = require('../electron/sessions-warning.cjs')

const translate = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_match, key) => values[key] || `{${key}}`)

function setup(response = 1) {
  const calls = []
  let releaseDialog
  const dialogClosed = new Promise((resolve) => { releaseDialog = resolve })
  const dialog = {
    showMessageBox: async (...args) => {
      calls.push({ type: 'dialog', args })
      await dialogClosed
      return { response }
    },
  }
  const warning = createSessionsWarning({
    dialog,
    shell: { showItemInFolder: (file) => calls.push({ type: 'show', file }) },
    t: translate,
    dismiss: (copy) => calls.push({ type: 'dismiss', copy }),
    log: (line) => calls.push({ type: 'log', line }),
    whenReady: async () => calls.push({ type: 'ready' }),
  })
  return { warning, calls, close: releaseDialog }
}

test('every session problem shows the affected file and the two actions', async () => {
  for (const [kind, location] of [['damaged', 'C:/copy.json'], ['replaced', 'C:/copy.json'], ['unreadable', 'C:/sessions.json']]) {
    const { warning, calls, close } = setup()
    const pending = warning.warn({ kind, copy: kind === 'unreadable' ? undefined : location, file: location })
    close()
    await pending
    const options = calls.find((call) => call.type === 'dialog').args.at(-1)
    assert.match(options.detail, /C:\/.*\.json/)
    assert.deepEqual(calls.filter((call) => call.type === 'log'), [{ type: 'log', line: `sessions: ${kind}` }])
    assert.deepEqual(options.buttons, ['Show the file', 'Close'])
    assert.equal(calls.filter((call) => call.type === 'ready').length, 1)
  }
})

test('button zero reveals the copy and dismisses it only after the dialog closes', async () => {
  const { warning, calls, close } = setup(0)
  const pending = warning.warn({ kind: 'damaged', copy: 'C:/sessions.damaged.json' })
  await Promise.resolve()
  assert.deepEqual(calls.filter((call) => call.type === 'dismiss' || call.type === 'show'), [])
  close()
  await pending
  assert.deepEqual(calls.slice(-2), [
    { type: 'show', file: 'C:/sessions.damaged.json' },
    { type: 'dismiss', copy: 'C:/sessions.damaged.json' },
  ])
})

test('a pending copy is shown again at startup', async () => {
  const { warning, calls, close } = setup()
  const startupWarning = createSessionsWarning({
    dialog: { showMessageBox: async (...args) => { calls.push({ type: 'dialog', args }); close(); return { response: 1 } } },
    shell: { showItemInFolder: () => {} },
    t: translate,
    dismiss: () => calls.push({ type: 'dismiss' }),
    pendingCopy: () => 'C:/sessions.damaged.json',
  })
  await startupWarning.warnPendingCopy()
  assert.equal(calls.filter((call) => call.type === 'dialog').length, 1)
  assert.match(calls.find((call) => call.type === 'dialog').args.at(-1).detail, /C:\/.*\.json/)
  assert.ok(warning)
})

test('closing the first of two overlapping warnings leaves the later copy pending at startup', async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-warnings-'))
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'sessions.json')
  const dialogs = []
  const store = createSessionsStore({ file })
  const warning = createSessionsWarning({
    dialog: { showMessageBox: () => new Promise((resolve) => dialogs.push(resolve)) },
    t: translate,
    dismiss: store.dismiss,
  })
  const showDamage = (text) => {
    fs.writeFileSync(file, text)
    store.load('one')
    return warning.warn({ kind: 'damaged', copy: store.pendingCopy() })
  }
  const first = showDamage('first')
  const second = showDamage('second')
  const latest = store.pendingCopy()
  await Promise.resolve()
  dialogs[0]({ response: 1 })
  await first
  assert.equal(createSessionsStore({ file }).pendingCopy(), latest)
  dialogs[1]({ response: 1 })
  await second
  assert.equal(store.pendingCopy(), null)
})

test('main wires the warning to the store and uses the store for session reads and writes', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.cjs'), 'utf8')
  assert.match(main, /createSessionsWarning/)
  assert.match(main, /onProblem: warnAboutSessions/)
  assert.match(main, /sessionsStore\.load\(sessionKey\(\)\)/)
  assert.match(main, /sessionsStore\.save\(sessionKey\(\), session\)/)
  assert.match(main, /sessionsWarning\.warnPendingCopy\(\)/)
  assert.match(main, /dismiss: \(copy\) => sessionsStore\.dismiss\(copy\)/)
})
