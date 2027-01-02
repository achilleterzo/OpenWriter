const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { t } = require('./i18n.cjs')
const { writeFileAtomic } = require('./atomic-write.cjs')
const { cleanTemperature } = require('./temperature.cjs')
const { cleanModelChoice } = require('./model-choice.cjs')
const { owDir } = require('./ow-location.cjs')

const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/
const MAX_TITLE_CHARS = 200
const MAX_MESSAGE_CHARS = 200000
const MAX_PASSAGES = 10
const MAX_PASSAGE_CHARS = 20000
const SKILL_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,59}$/
const tokenCount = (value) => (Number.isInteger(value) && value >= 0 ? value : 0)
const skillIds = (value) => [...new Set((Array.isArray(value) ? value : []).filter((id) => typeof id === 'string' && SKILL_ID_PATTERN.test(id)))].slice(0, 50)

/**
 * Le conversazioni con l'assistente vivono in `<progetto>/.ow/chat/<id>.json`:
 *   { id, title, createdAt, updatedAt, parentId, branchedAt, contextFrom: [id…], skillOverrides: { add: [id…], remove: [id…] }, passages: [{ text, title, filePath }], messages: [{ role, content, at, error?, thinking?, name?, toolCall?, images?, files?, usage? }] }
 * `role` può essere 'tool': il risultato di uno strumento (`name`) chiamato dall'assistente (`toolCall` nel messaggio precedente).
 * `parentId` e `branchedAt` descrivono un ramo (indice dell'ultimo messaggio copiato dalla conversazione di origine);
 * `contextFrom` elenca altre conversazioni da fornire come contesto precedente; `skillOverrides` aggiunge o toglie skill di scrittura
 * rispetto a quelle attive di default nel progetto; `passages` sono brani del documento in discussione: se ci sono, al modello vanno
 * loro al posto del documento intero.
 * Sono JSON leggibili: servono anche da log e possono essere versionati con il progetto.
 */
function createChatStore({ getProjectPath }) {
  const directory = () => {
    const project = getProjectPath()
    if (!project) throw new Error(t('No project open'))
    return path.join(owDir(project), 'chat')
  }

  function fileFor(id) {
    if (!ID_PATTERN.test(String(id))) throw new Error(t('Invalid conversation identifier'))
    return path.join(directory(), `${id}.json`)
  }

  function writeAtomic(file, content) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    writeFileAtomic(file, content)
  }

  const text = (value, limit) => String(value ?? '').slice(0, limit)
  const MAX_QUEUE = 20
  const cleanQueue = (value) => (Array.isArray(value) ? value : [])
    .filter((item) => item && typeof item.text === 'string' && item.text.trim())
    .slice(0, MAX_QUEUE)
    .map((item) => ({ id: text(item.id, 80) || `${Date.now()}-${Math.random()}`, text: text(item.text, MAX_MESSAGE_CHARS), now: item.now === true }))
  const optionalId = (value) => (typeof value === 'string' && ID_PATTERN.test(value) ? value : null)

  function normalize(input, existing = {}) {
    const now = new Date().toISOString()
    return {
      id: input.id,
      title: text(input.title ?? existing.title, MAX_TITLE_CHARS).trim() || t('New conversation'),
      createdAt: existing.createdAt || input.createdAt || now,
      updatedAt: now,
      parentId: optionalId(input.parentId),
      branchedAt: Number.isInteger(input.branchedAt) ? input.branchedAt : null,
      contextFrom: [...new Set((Array.isArray(input.contextFrom) ? input.contextFrom : []).map(optionalId).filter(Boolean))].filter((id) => id !== input.id),
      skillOverrides: { add: skillIds(input.skillOverrides?.add), remove: skillIds(input.skillOverrides?.remove) },
      // Temperatura propria della conversazione ('' = segue quella del progetto).
      temperature: cleanTemperature(input.temperature),
      // Navigazione web della conversazione: '' = come nelle impostazioni, 'off' spenta, 'visible' con la pagina in vista, 'hidden' nascosta.
      webMode: ['off', 'visible', 'hidden'].includes(input.webMode) ? input.webMode : '',
      // Modello scelto per questa conversazione dal selettore della chat (null = quello del progetto, o le impostazioni generali).
      selection: cleanModelChoice(input.selection),
      // Task in coda (e iniezioni non ancora consegnate): sopravvivono a un arresto improvviso. Si cambiano solo con `setQueue`: un salvataggio della conversazione,
      // anche con una copia vecchia in mano, lascia quella che è già su disco.
      queue: cleanQueue(existing.queue),
      passages: (Array.isArray(input.passages) ? input.passages : [])
        .filter((passage) => passage && typeof passage.text === 'string' && passage.text.trim())
        .slice(0, MAX_PASSAGES)
        .map((passage) => ({ text: text(passage.text, MAX_PASSAGE_CHARS), title: text(passage.title, MAX_TITLE_CHARS), filePath: typeof passage.filePath === 'string' ? passage.filePath : null })),
      messages: (Array.isArray(input.messages) ? input.messages : [])
        .filter((message) => message && ['user', 'assistant', 'tool'].includes(message.role))
        .map((message) => ({
          role: message.role,
          content: text(message.content, MAX_MESSAGE_CHARS),
          at: typeof message.at === 'string' ? message.at : now,
          ...(message.error ? { error: true } : {}),
          // Risposta interrotta dall'utente a metà: il turno si può riprendere da lì (src/lib/chatResume.js).
          ...(message.role === 'assistant' && message.interrupted ? { interrupted: true } : {}),
          // Ragionamento mostrato dal modello e chiamate agli strumenti restano nel log della conversazione.
          // Contesto allegato dall'app (es. una nota): etichetta mostrata all'utente, dettaglio inviato al modello, id della nota per il collegamento.
          ...(message.role === 'user' && message.attachment && typeof message.attachment === 'object'
            ? { attachment: { label: text(message.attachment.label, 300), detail: text(message.attachment.detail, MAX_MESSAGE_CHARS), ...(message.attachment.noteId ? { noteId: text(message.attachment.noteId, 80) } : {}), ...(message.attachment.source === 'mcp' ? { source: 'mcp', agent: text(message.attachment.agent, 60) } : {}), ...(message.attachment.hidden === true ? { hidden: true, ...(message.attachment.source === 'ai-check' ? { source: 'ai-check' } : {}) } : {}) } }
            : {}),
          ...(message.role === 'assistant' && message.nextPrompt ? { nextPrompt: text(message.nextPrompt, 300) } : {}),
          ...(message.thinking ? { thinking: text(message.thinking, MAX_MESSAGE_CHARS) } : {}),
          ...(message.role === 'tool' ? { name: text(message.name, 60) } : {}),
          // Le immagini restano su disco (.ow/chat/attachments): nel JSON ci sono solo riferimenti.
          ...(Array.isArray(message.images) && message.images.some((image) => ID_PATTERN.test(String(image?.id || '')))
            ? { images: message.images.filter((image) => ID_PATTERN.test(String(image?.id || ''))).map((image) => ({ id: image.id, mime: image.mime === 'image/jpeg' ? 'image/jpeg' : 'image/png', label: text(image.label, 120) })) }
            : {}),
          // PDF allegati dall'utente: come le immagini, nel JSON solo il riferimento al file in .ow/chat/attachments.
          ...(message.role === 'user' && Array.isArray(message.files) && message.files.some((file) => ID_PATTERN.test(String(file?.id || '')))
            ? { files: message.files.filter((file) => ID_PATTERN.test(String(file?.id || ''))).map((file) => ({ id: file.id, mime: 'application/pdf', label: text(file.label, 200), size: tokenCount(file.size) })) }
            : {}),
          // Token letti e generati dal modello per produrre la risposta.
          ...(message.role === 'assistant' && message.usage && (tokenCount(message.usage.input) || tokenCount(message.usage.output))
            ? { usage: { input: tokenCount(message.usage.input), output: tokenCount(message.usage.output), ...(Number.isInteger(message.usage.cached) && message.usage.cached >= 0 ? { cached: message.usage.cached } : {}) } }
            : {}),
          ...(message.toolCall && typeof message.toolCall === 'object' ? { toolCall: { name: text(message.toolCall.name, 60), arguments: message.toolCall.arguments ?? {} } } : {}),
        })),
    }
  }

  function readConversation(id) {
    const file = fileFor(id)
    if (!fs.existsSync(file)) throw new Error(t('Conversation not found'))
    try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { throw new Error(t('{id}.json is not valid JSON', { id })) }
  }

  const summary = (conversation) => ({
    id: conversation.id,
    title: conversation.title,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    parentId: conversation.parentId ?? null,
    branchedAt: conversation.branchedAt ?? null,
    messageCount: Array.isArray(conversation.messages) ? conversation.messages.length : 0,
  })

  function list() {
    let names = []
    try { names = fs.readdirSync(directory()) } catch { return [] }
    const conversations = []
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      // Un file illeggibile non deve nascondere tutte le altre conversazioni.
      try { conversations.push(summary(JSON.parse(fs.readFileSync(path.join(directory(), name), 'utf8')))) } catch {}
    }
    return conversations.sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)))
  }

  function create(input = {}) {
    // Id ordinabile per data: gli elenchi su disco restano cronologici anche senza leggerli.
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
    const id = `${stamp}-${crypto.randomBytes(3).toString('hex')}`
    const conversation = normalize({ ...input, id })
    writeAtomic(fileFor(id), JSON.stringify(conversation, null, 2))
    return conversation
  }

  function save(input) {
    const file = fileFor(input?.id)
    let existing = {}
    if (fs.existsSync(file)) existing = readConversation(input.id)
    const conversation = normalize(input, existing)
    writeAtomic(file, JSON.stringify(conversation, null, 2))
    return conversation
  }

  // Solo la coda: la scrive subito, senza toccare il resto né la data di modifica (l'elenco delle conversazioni non si riordina).
  function setQueue(id, queue) {
    const file = fileFor(id)
    if (!fs.existsSync(file)) return []
    const conversation = readConversation(id)
    conversation.queue = cleanQueue(queue)
    writeAtomic(file, JSON.stringify(conversation, null, 2))
    return conversation.queue
  }

  const attachmentsDirectory = () => path.join(directory(), 'attachments')
  // Formati degli allegati su disco: immagini (dagli strumenti o dall'utente) e PDF allegati dall'utente.
  const ATTACHMENT_TYPES = [['png', 'image/png'], ['jpg', 'image/jpeg'], ['pdf', 'application/pdf']]
  const attachmentMime = (mime) => (ATTACHMENT_TYPES.some(([, known]) => known === mime) ? mime : 'image/png')
  const attachmentExtension = (mime) => ATTACHMENT_TYPES.find(([, known]) => known === attachmentMime(mime))[0]

  function saveAttachment({ mime, data }) {
    const buffer = Buffer.from(String(data || ''), 'base64')
    if (!buffer.length) throw new Error(t('Empty attachment'))
    // L'id deriva dal contenuto: la stessa immagine riguardata più volte (o riallegata) è un solo file.
    const id = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 32)
    const file = path.join(attachmentsDirectory(), `${id}.${attachmentExtension(mime)}`)
    if (!fs.existsSync(file)) {
      fs.mkdirSync(attachmentsDirectory(), { recursive: true })
      fs.writeFileSync(file, buffer)
    }
    return { id, mime: attachmentMime(mime) }
  }

  function getAttachment(id) {
    if (!ID_PATTERN.test(String(id))) throw new Error(t('Invalid attachment identifier'))
    for (const [extension, mime] of ATTACHMENT_TYPES) {
      const file = path.join(attachmentsDirectory(), `${id}.${extension}`)
      if (fs.existsSync(file)) return { mime, data: fs.readFileSync(file).toString('base64') }
    }
    throw new Error(t('Attachment not found'))
  }

  const attachmentIds = (conversation) => (conversation.messages || []).flatMap((message) => [...(message.images || []), ...(message.files || [])].map((entry) => entry.id))

  // Stato di sessione della conversazione (ADR 0008): un Markdown accanto al suo JSON, `<id>.state.md`, che segue la conversazione quando si copia o si elimina.
  // Non è un documento del progetto: sta in `.ow` e lo scrive il compattatore (src/lib/sessionState.js).
  const MAX_STATE_CHARS = 200000
  const stateFileFor = (id) => fileFor(id).replace(/\.json$/, '.state.md')
  function getState(id) {
    const file = stateFileFor(id)
    return { path: file, exists: fs.existsSync(file), markdown: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '' }
  }
  function setState(id, markdown) {
    if (!fs.existsSync(fileFor(id))) throw new Error(t('Conversation not found'))
    writeAtomic(stateFileFor(id), text(markdown, MAX_STATE_CHARS))
    return getState(id)
  }

  // Elimina la conversazione e gli allegati che nessun'altra conversazione (ad esempio un ramo) usa ancora.
  function remove(id) {
    let own = []
    try { own = attachmentIds(readConversation(id)) } catch {}
    fs.rmSync(fileFor(id), { force: true })
    fs.rmSync(stateFileFor(id), { force: true })
    if (own.length) {
      const stillUsed = new Set()
      for (const name of fs.existsSync(directory()) ? fs.readdirSync(directory()) : []) {
        if (!name.endsWith('.json')) continue
        try { for (const used of attachmentIds(JSON.parse(fs.readFileSync(path.join(directory(), name), 'utf8')))) stillUsed.add(used) } catch {}
      }
      for (const attachment of own.filter((item) => !stillUsed.has(item))) {
        for (const [extension] of ATTACHMENT_TYPES) fs.rmSync(path.join(attachmentsDirectory(), `${attachment}.${extension}`), { force: true })
      }
    }
    sweepAttachments()
    return true
  }

  // Toglie gli allegati che nessuna conversazione cita più (restano quando una chat viene modificata o troncata, o con versioni vecchie).
  // Quelli recenti si lasciano: potrebbero appartenere a una conversazione non ancora salvata.
  function sweepAttachments() {
    if (!fs.existsSync(attachmentsDirectory())) return
    const used = new Set()
    for (const name of fs.existsSync(directory()) ? fs.readdirSync(directory()) : []) {
      if (!name.endsWith('.json')) continue
      try { for (const attachment of attachmentIds(JSON.parse(fs.readFileSync(path.join(directory(), name), 'utf8')))) used.add(attachment) } catch { return } // un JSON illeggibile: meglio non togliere nulla
    }
    const limit = Date.now() - 10 * 60 * 1000
    for (const name of fs.readdirSync(attachmentsDirectory())) {
      const file = path.join(attachmentsDirectory(), name)
      try {
        if (!used.has(path.parse(name).name) && fs.statSync(file).mtimeMs < limit) fs.rmSync(file, { force: true })
      } catch { /* file già sparito */ }
    }
  }

  // Copia una conversazione (e gli allegati che usa) nella chat di un altro progetto: serve a proseguirla lì.
  function copyTo(id, targetProject) {
    const conversation = readConversation(id)
    const targetChat = path.join(owDir(path.resolve(String(targetProject))), 'chat')
    fs.mkdirSync(targetChat, { recursive: true })
    fs.writeFileSync(path.join(targetChat, `${id}.json`), JSON.stringify(conversation, null, 2))
    const state = getState(id)
    if (state.exists) fs.writeFileSync(path.join(targetChat, `${id}.state.md`), state.markdown)
    for (const attachment of new Set(attachmentIds(conversation))) {
      if (!ID_PATTERN.test(String(attachment))) continue
      for (const [extension] of ATTACHMENT_TYPES) {
        const source = path.join(attachmentsDirectory(), `${attachment}.${extension}`)
        if (!fs.existsSync(source)) continue
        fs.mkdirSync(path.join(targetChat, 'attachments'), { recursive: true })
        fs.copyFileSync(source, path.join(targetChat, 'attachments', `${attachment}.${extension}`))
      }
    }
    return id
  }

  function ensureDirectory() {
    fs.mkdirSync(directory(), { recursive: true })
    return directory()
  }

  return { list, get: readConversation, create, save, setQueue, remove, copyTo, ensureDirectory, saveAttachment, getAttachment, getState, setState }
}

module.exports = { createChatStore }
