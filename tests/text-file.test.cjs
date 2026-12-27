const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { decodeText, encodeText, readTextFile, writeTextFile, isBinaryName } = require('../electron/text-file.cjs')

test('a non-UTF-8 target cannot be backed up as text', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-text-write-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'a.txt')
  const original = Buffer.from([0xe9])
  fs.writeFileSync(file, original)
  assert.throws(() => writeTextFile(file, 'new', { forceKeepPrevious: true }), { code: 'EXTERNAL_BACKUP_FAILED' })
  assert.deepEqual(fs.readFileSync(file), original)
})

test('decodeText: UTF-8 con o senza firma, e tipo di a capo', () => {
  assert.deepEqual(decodeText(Buffer.from('uno\ndue\n')), { text: 'uno\ndue\n', eol: 'lf', bom: false, encoding: 'utf8' })
  assert.deepEqual(decodeText(Buffer.from('uno\r\ndue\r\n')), { text: 'uno\ndue\n', eol: 'crlf', bom: false, encoding: 'utf8' })
  const withBom = decodeText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('è ok')]))
  assert.deepEqual(withBom, { text: 'è ok', eol: 'lf', bom: true, encoding: 'utf8' })
  // Più tipi di a capo: vince il prevalente.
  assert.equal(decodeText(Buffer.from('a\r\nb\r\nc\n')).eol, 'crlf')
  assert.equal(decodeText(Buffer.from('a\nb\nc\r\n')).eol, 'lf')
})

test('decodeText: un file binario o un UTF-8 rovinato non si aprono', () => {
  assert.throws(() => decodeText(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x01])), { code: 'NOT_TEXT' })
  assert.throws(() => decodeText(Buffer.from([0x81, 0x02, 0x03, 0xff])), { code: 'NOT_TEXT' })
  assert.throws(() => decodeText(Buffer.concat([Buffer.from('però più così '), Buffer.from([0xff])])), { code: 'NOT_TEXT' })
})

test('decodeText: UTF-16 (con o senza firma) e Windows-1252, e il salvataggio rimette gli stessi byte', () => {
  const text = 'città “nuova” — 5 €\r\nfine\r\n'
  const little = Buffer.from(text, 'utf16le')
  const cases = [
    [Buffer.concat([Buffer.from([0xff, 0xfe]), little]), 'utf16le', true],
    [Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(little).swap16()]), 'utf16be', true],
    [little, 'utf16le', false],
    [Buffer.from([0x63, 0x69, 0x74, 0x74, 0xe0, 0x20, 0x93, 0x80, 0x94, 0x0d, 0x0a]), 'windows-1252', false],
  ]
  for (const [bytes, encoding, bom] of cases) {
    const read = decodeText(bytes)
    assert.deepEqual([read.encoding, read.bom, read.eol], [encoding, bom, 'crlf'])
    assert.ok(read.text.startsWith('città '))
    assert.ok(encodeText(read.text, read).equals(bytes), encoding)
  }
  assert.throws(() => encodeText('ok ✓', { encoding: 'windows-1252' }), { code: 'UNENCODABLE' })
})

test('encodeText rimette a capo e firma: nessun cambiamento oltre alle modifiche', () => {
  const original = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('riga 1\r\nriga 2\r\n')])
  const { text, eol, bom } = decodeText(original)
  assert.ok(encodeText(text, { eol, bom }).equals(original), 'a parità di testo il file è identico byte per byte')
  assert.equal(encodeText('x\ny', { eol: 'crlf' }).toString(), 'x\r\ny')
  assert.equal(encodeText('x\ny').toString(), 'x\ny')
})

test('readTextFile e writeTextFile: limite di dimensione, scrittura fedele e permessi conservati', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-text-'))
  try {
    const file = path.join(directory, 'script.sh')
    fs.writeFileSync(file, '#!/bin/sh\r\necho ciao\r\n', { mode: 0o755 })
    const read = await readTextFile(file)
    assert.deepEqual([read.content, read.eol, read.bom], ['#!/bin/sh\necho ciao\n', 'crlf', false])
    writeTextFile(file, read.content.replace('ciao', 'mondo'), { eol: read.eol, bom: read.bom })
    assert.equal(fs.readFileSync(file, 'utf8'), '#!/bin/sh\r\necho mondo\r\n')
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o755, 'il file resta eseguibile')
    await assert.rejects(() => readTextFile(file, { limit: 5 }), { code: 'TEXT_TOO_LARGE' })
    await assert.rejects(() => readTextFile(directory), /Not a file/)
    const binary = path.join(directory, 'dati.dat')
    fs.writeFileSync(binary, Buffer.from([1, 2, 0, 3]))
    await assert.rejects(() => readTextFile(binary), { code: 'NOT_TEXT' })
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

test('writeTextFile: la copia esterna è obbligatoria e protegge il file se fallisce', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-text-write-'))
  const file = path.join(dir, 'a.txt')
  fs.writeFileSync(file, 'modifica esterna')
  assert.throws(
    () => writeTextFile(file, 'testo dell\'editor', { expectedText: 'testo originale', keepPrevious: () => { throw new Error('cronologia rotta') } }),
    (error) => error.code === 'EXTERNAL_BACKUP_FAILED',
  )
  assert.equal(fs.readFileSync(file, 'utf8'), 'modifica esterna')
})

test('writeTextFile: con versioni automatiche spente la copia esterna viene comunque chiamata', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-text-write-'))
  const file = path.join(dir, 'a.txt')
  fs.writeFileSync(file, 'modifica esterna')
  const kept = []
  writeTextFile(file, 'testo dell\'editor', { expectedText: 'testo originale', keepPrevious: (text) => kept.push(text) })
  assert.deepEqual(kept, ['modifica esterna'])
  assert.equal(fs.readFileSync(file, 'utf8'), 'testo dell\'editor')
})

test('writeTextFile: Salva con nome protegge il file esistente', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-text-write-'))
  const file = path.join(dir, 'a.txt')
  fs.writeFileSync(file, 'versione precedente')
  const kept = []
  writeTextFile(file, 'nuova versione', { forceKeepPrevious: true, keepPrevious: (text) => kept.push(text) })
  assert.deepEqual(kept, ['versione precedente'])
  assert.equal(fs.readFileSync(file, 'utf8'), 'nuova versione')
})

test('isBinaryName: estensioni note non testuali', () => {
  for (const name of ['a.zip', 'B.EXE', 'foto.psd', 'dati.sqlite', 'font.woff2']) assert.equal(isBinaryName(name), true, name)
  for (const name of ['main.js', 'Makefile', '.gitignore', 'config.json', 'log.txt', 'noext', 'a.csv']) assert.equal(isBinaryName(name), false, name)
})
