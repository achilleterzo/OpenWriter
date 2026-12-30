const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createPasswordStore } = require('../electron/browser-passwords.cjs')
const { createBrowserAuth } = require('../electron/browser-auth.cjs')

const secrets = { available: () => true, encrypt: (text) => Buffer.from(text, 'utf8').reverse().toString('base64'), decrypt: (value) => Buffer.from(value, 'base64').reverse().toString('utf8') }
const basic = { scheme: 'basic', realm: 'Area riservata', isProxy: false }
const address = 'https://example.com/privato'

function setup() {
  const store = createPasswordStore({ directory: fs.mkdtempSync(path.join(os.tmpdir(), 'ow-auth-')), secrets })
  const asked = []
  const auth = createBrowserAuth({ store, ask: (_contents, request) => { asked.push(request); return true }, saveDelay: 60_000 })
  const replies = []
  const challenge = (contents = { id: 1 }, url = address, options) => auth.challenge(contents, url, basic, (...reply) => replies.push(reply), options)
  return { store, auth, asked, replies, challenge }
}

test('accesso HTTP: si chiede, si salva solo se accettato, poi si usa da sé', () => {
  const { store, auth, asked, replies, challenge } = setup()
  challenge()
  challenge() // due richieste insieme: una sola domanda
  assert.equal(asked.length, 1)
  auth.respond(asked[0].requestId, { username: 'anna', password: 'segreta', save: true })
  assert.deepEqual(replies, [['anna', 'segreta'], ['anna', 'segreta']])
  assert.equal(store.list().length, 0, 'non ancora accettata')
  auth.settled({ id: 1 })
  assert.equal(store.list().length, 1)
  assert.equal(store.listFor('https://example.com').length, 0, 'non si propone nei moduli')
  assert.equal(store.find('https://example.com', 'anna'), null)

  challenge({ id: 2 })
  assert.deepEqual(replies.at(-1), ['anna', 'segreta'])
  assert.equal(asked.length, 1)
  challenge({ id: 2 }) // rifiutata: si domanda
  assert.equal(asked.length, 2)
  assert.equal(asked[1].retry, true)
  assert.equal(asked[1].username, 'anna')
})

test('accesso HTTP: una password rifiutata non si salva; rinunciare lascia la pagina di errore', () => {
  const { store, auth, asked, replies, challenge } = setup()
  challenge()
  auth.respond(asked[0].requestId, { username: 'anna', password: 'sbagliata', save: true })
  challenge()
  assert.equal(asked[1].retry, true)
  auth.respond(asked[1].requestId, null)
  auth.settled({ id: 1 })
  assert.equal(store.list().length, 0)
  assert.deepEqual(replies.at(-1), [])
})

test('accesso HTTP: schede isolate e siti non sicuri non usano né salvano password; il proxy resta a Chromium', () => {
  const { store, auth, asked, replies, challenge } = setup()
  store.save({ origin: 'https://example.com', realm: basic.realm, username: 'anna', password: 'segreta' })
  challenge({ id: 1 }, address, { isolated: true })
  assert.equal(replies.length, 0)
  assert.equal(asked[0].saveable, false)
  challenge({ id: 3 }, 'http://nas.local/')
  assert.equal(asked[1].secure, false)
  assert.equal(asked[1].saveable, false)
  auth.closed({ id: 3 })
  assert.deepEqual(replies.at(-1), [])
  assert.equal(auth.handles({ scheme: 'basic', isProxy: true }), false)
  assert.equal(auth.handles({ scheme: 'ntlm', isProxy: false }), false)
})
