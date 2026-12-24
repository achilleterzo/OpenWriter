const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { createMcpHttp } = require('../electron/mcp-http.cjs')

const freePort = () => new Promise((resolve) => { const probe = net.createServer(); probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)) }) })

test('mcp-http: la porta scelta si salva, resta e il token non cambia', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-http-'))
  try {
    const http = createMcpHttp({ directory, serverPath: 'x', packaged: false, execPath: 'x' })
    const port = await freePort()
    const first = await http.setPort(port)
    assert.equal(first.port, port)
    assert.equal(first.url, `http://127.0.0.1:${port}/mcp`)
    const token = first.token
    assert.ok(token.length >= 16)
    // Cambiando di nuovo porta il token resta: la configurazione dell'agente cambia solo per l'indirizzo.
    const other = await freePort()
    const second = await http.setPort(other)
    assert.equal(second.port, other)
    assert.equal(second.token, token)
    // Stessa porta: nessun errore, anche se la porta è quella già in uso da noi.
    assert.equal((await http.setPort(other)).port, other)
    // Una nuova istanza (riavvio dell'app) ritrova la stessa porta.
    assert.equal(createMcpHttp({ directory, serverPath: 'x', packaged: false, execPath: 'x' }).status().port, other)
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('mcp-http: porte non ammesse o occupate si rifiutano senza cambiare nulla', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-http-'))
  const busy = net.createServer()
  try {
    const http = createMcpHttp({ directory, serverPath: 'x', packaged: false, execPath: 'x' })
    const good = await freePort()
    await http.setPort(good)
    for (const value of [80, 1023, 65536, 3.5, 'abc', '', null, -1]) await assert.rejects(() => http.setPort(value), /1024 and 65535/)
    const taken = await new Promise((resolve) => busy.listen(0, '127.0.0.1', () => resolve(busy.address().port)))
    await assert.rejects(() => http.setPort(taken), /already in use/)
    assert.equal(http.status().port, good, 'la porta di prima resta')
  } finally {
    busy.close()
    fs.rmSync(directory, { recursive: true, force: true })
  }
})
