const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createProjectTools } = require('../electron/project-tools.cjs')
const { createDocumentExporter, cleanHtml, withoutFrontMatter } = require('../electron/export-documents.cjs')

function setup() {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'ow-export-'))
  fs.mkdirSync(path.join(project, 'cap'), { recursive: true })
  fs.writeFileSync(path.join(project, 'cap', 'uno.md'), '---\ntitle: Uno\n---\n# Primo\n\nTesto *uno*.\n\n![logo](logo.png)\n<script>alert(1)</script>\n')
  fs.writeFileSync(path.join(project, 'cap', 'logo.png'), Buffer.from('iVBORw0KGgo=', 'base64'))
  fs.writeFileSync(path.join(project, 'due.md'), '# Secondo\n\n| a | b |\n|---|---|\n| 1 | 2 |\n')
  fs.writeFileSync(path.join(project, 'dati.json'), '{}')
  const tools = createProjectTools({ getProjectPath: () => project, readDocument: async () => ({ content: '' }) })
  const rendered = {}
  const exporter = createDocumentExporter({
    resolvePath: (file) => tools.resolvePath(file),
    renderPdf: async (html, file) => { rendered.pdf = html; fs.writeFileSync(file, 'PDF') },
    renderDocx: async (html, title) => { rendered.docx = { html, title }; return Buffer.from('DOCX') },
  })
  return { project, exporter, rendered }
}

test('export-documents: più file Markdown in un PDF, nell\'ordine dato, ognuno su una pagina nuova', async () => {
  const { project, exporter, rendered } = setup()
  const result = await exporter.exportDocuments({ files: ['cap/uno.md', 'due.md'], output: 'out/libro.pdf', title: 'Il libro' })
  assert.equal(result.path, 'out/libro.pdf')
  assert.deepEqual(result.files, ['cap/uno.md', 'due.md'])
  assert.equal(fs.readFileSync(path.join(project, 'out', 'libro.pdf'), 'utf8'), 'PDF')
  const html = rendered.pdf
  assert.ok(html.indexOf('Il libro') < html.indexOf('Primo') && html.indexOf('Primo') < html.indexOf('Secondo'), 'titolo, poi i file nell\'ordine')
  assert.equal((html.match(/page-break-after: always/g) || []).length, 2, 'dopo il titolo e tra i due file')
  assert.ok(!html.includes('title: Uno'), 'il front matter non c\'è')
  assert.ok(html.includes('data:image/png;base64,'), 'l\'immagine relativa è incorporata')
  assert.ok(!/<script/i.test(html), 'niente script')
  assert.ok(html.includes('<table>'), 'le tabelle si convertono')
  assert.equal(result.embeddedImages, 1)
})

test('export-documents: DOCX, senza titolo e senza interruzioni se non servono; mai sovrascrivere; solo file del progetto', async () => {
  const { project, exporter, rendered } = setup()
  await exporter.exportDocuments({ files: ['due.md', 'cap/uno.md'], output: 'tutto.docx', pageBreaks: false })
  assert.equal(fs.readFileSync(path.join(project, 'tutto.docx'), 'utf8'), 'DOCX')
  assert.equal(rendered.docx.title, 'tutto')
  assert.ok(!rendered.docx.html.includes('page-break'))
  await assert.rejects(exporter.exportDocuments({ files: ['due.md'], output: 'tutto.docx' }), /already exists/)
  await assert.rejects(exporter.exportDocuments({ files: ['due.md'], output: 'x.txt' }), /\.pdf or \.docx/)
  await assert.rejects(exporter.exportDocuments({ files: [], output: 'x.pdf' }), /at least one/)
  await assert.rejects(exporter.exportDocuments({ files: ['dati.json'], output: 'x.pdf' }), /Only Markdown/)
  await assert.rejects(exporter.exportDocuments({ files: ['nope.md'], output: 'x.pdf' }), /File not found/)
  await assert.rejects(exporter.exportDocuments({ files: ['../fuori.md'], output: 'x.pdf' }), /outside the project/)
  await assert.rejects(exporter.exportDocuments({ files: ['due.md'], output: '../fuori.pdf' }), /outside the project/)
})

test('export-documents: pulizia dell\'HTML e del front matter', () => {
  assert.equal(cleanHtml('<p onclick="x()">a</p><iframe src="u"></iframe><a href="javascript:alert(1)">l</a>'), '<p>a</p><a href="#">l</a>')
  assert.equal(withoutFrontMatter('---\ntitle: x\n---\nTesto'), 'Testo')
  assert.equal(withoutFrontMatter('---\n\nTesto\n---\nAltro'), '---\n\nTesto\n---\nAltro', 'una linea orizzontale non è un front matter')
})

test('export-documents: indice con i titoli dei documenti, e file scelto dall\'utente (anche fuori dal progetto, sovrascrivibile)', async () => {
  const { project, exporter, rendered } = setup()
  const result = await exporter.exportDocuments({ files: ['cap/uno.md', 'due.md'], output: 'indice.pdf', title: 'Libro', toc: true, tocTitle: 'Indice' })
  const html = rendered.pdf
  assert.equal(result.tocEntries, 2)
  assert.ok(html.indexOf('Libro') < html.indexOf('Indice') && html.indexOf('Indice') < html.indexOf('id="toc-0-0"'))
  assert.match(html, /<a href="#toc-0-0">Primo<\/a>/)
  assert.match(html, /<a href="#toc-1-1">Secondo<\/a>/)
  assert.equal((html.match(/page-break-after: always/g) || []).length, 3, 'titolo, indice, primo file')
  const chosen = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ow-out-')), 'scelto.docx')
  fs.writeFileSync(chosen, 'vecchio')
  const second = await exporter.exportDocuments({ files: ['due.md'], absoluteOutput: chosen })
  assert.equal(second.absolute, chosen)
  assert.equal(fs.readFileSync(chosen, 'utf8'), 'DOCX', 'il file scelto con la finestra di salvataggio si sovrascrive')
  void project
})
