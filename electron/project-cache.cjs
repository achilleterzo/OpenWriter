const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { writeFileAtomic } = require('./atomic-write.cjs')
const { pathKey } = require('./path-compare.cjs')
const { MIME_TYPES } = require('./project-icon.cjs')
const { createProjectReader } = require('./project-reader.cjs')

const ICON_SIDE = 256
// Quel che si risponde di un progetto mai letto, mentre il suo disco si legge: non si indicizza né si condivide ancora.
const UNKNOWN = Object.freeze({ name: '', missing: false, searchIndex: false, shared: false, web: false, icon: null })

/**
 * Cache locale di quel che serve a disegnare l'elenco dei progetti e la Home: nome, icona, presenza della cartella, opzioni di ricerca e sotto-progetti. I progetti
 * possono stare su dischi diversi, anche meccanici, esterni o di rete: leggerli tutti all'avvio li sveglia uno per uno. Il disco di un progetto si legge solo la
 * prima volta, quando lo si apre o se ne cambiano le impostazioni, e con Aggiorna nella Home; sempre in un altro thread (project-reader.cjs).
 *
 * `directory()/project-cache.json` e `directory()/project-icons/<hash>.<estensione>` (le icone PNG ridotte a 256 px). È una cache: si può cancellare.
 * `resize(buffer)`: riduce un PNG (lo fa il processo principale con `nativeImage`); `onChange()`: una lettura ha cambiato qualcosa; `run(op, cartella, dati)`: il lettore.
 */
function createProjectCache({ directory, resize = (buffer) => buffer, onChange = () => {}, run = createProjectReader() }) {
  const cacheFile = () => path.join(directory(), 'project-cache.json')
  const iconDirectory = () => path.join(directory(), 'project-icons')
  const hash = (value) => crypto.createHash('sha1').update(value).digest('hex')
  const iconPath = (key, kind) => path.join(iconDirectory(), `${hash(key)}.${kind}`)
  const loading = new Map() // chiave → prima lettura in corso
  const looking = new Map() // chiave → controllo in corso
  const rechecked = new Set()
  let entries = null

  function all() {
    if (entries) return entries
    try {
      const parsed = JSON.parse(fs.readFileSync(cacheFile(), 'utf8'))
      entries = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch { entries = {} }
    return entries
  }

  function save() {
    try {
      fs.mkdirSync(directory(), { recursive: true })
      writeFileAtomic(cacheFile(), JSON.stringify(all()))
    } catch (error) { console.error('Cache dei progetti non scritta:', error.message) }
  }

  const removeIconCopies = (key) => { for (const kind of Object.keys(MIME_TYPES)) fs.rmSync(iconPath(key, kind), { force: true }) }

  // Salva quel che si è letto. Una cartella che non c'è (disco scollegato) conserva nome, icona e opzioni di prima: si segna soltanto assente.
  function store(key, found) {
    const previous = all()[key]
    let next
    if (found.missing) {
      next = { ...UNKNOWN, ...previous, missing: true }
    } else {
      const { image, ...values } = found
      let icon = null
      let iconHash = ''
      try {
        removeIconCopies(key)
        if (image) {
          const buffer = Buffer.from(image.buffer)
          fs.mkdirSync(iconDirectory(), { recursive: true })
          fs.writeFileSync(iconPath(key, image.kind), image.kind === 'png' ? resize(buffer) : buffer)
          icon = image.kind
          iconHash = hash(buffer)
        }
      } catch (error) { console.error('Icona del progetto non messa in cache:', error.message) }
      next = { ...values, icon, iconHash, ...(previous?.owners ? { owners: previous.owners } : {}) }
    }
    if (JSON.stringify(previous) === JSON.stringify(next)) return previous
    all()[key] = next
    save()
    onChange()
    return next
  }

  // Rilegge il progetto dal suo disco.
  const refresh = async (project) => store(pathKey(project), await run('read', project))

  // Quel che si sa del progetto; uno mai visto si legge (una volta sola anche se lo chiedono in tanti).
  function ready(project) {
    const key = pathKey(project)
    if (all()[key]) return Promise.resolve(entry(project))
    let job = loading.get(key)
    if (!job) {
      job = refresh(project).finally(() => loading.delete(key))
      loading.set(key, job)
    }
    return job
  }

  const inBackground = (job) => { job.catch((error) => console.error('Progetto non letto:', error.message)) }

  // Lo stesso, senza aspettare. Uno segnato assente si ricontrolla una volta per sessione.
  function entry(project) {
    const key = pathKey(project)
    const known = all()[key]
    if (!known) { inBackground(ready(project)); return UNKNOWN }
    if (known.missing && !rechecked.has(key)) {
      rechecked.add(key)
      inBackground(refresh(project))
    }
    return known
  }

  // L'icona come data URL, o null.
  async function icon(project) {
    const key = pathKey(project)
    const copy = ({ icon: kind }) => (kind ? `data:${MIME_TYPES[kind]};base64,${fs.readFileSync(iconPath(key, kind)).toString('base64')}` : null)
    try { return copy(await ready(project)) } catch {
      // La copia è sparita (cartella della cache ripulita): si rilegge dal progetto.
      try { return copy(await refresh(project)) } catch { return null }
    }
  }

  // Opzioni, pagine web e segni delle cartelle letti adesso dal disco (in un altro thread), per cercare e leggere; la voce in cache si aggiorna.
  // Più richieste insieme per lo stesso progetto ne fanno una sola.
  function look(project) {
    const key = pathKey(project)
    let job = looking.get(key)
    if (!job) {
      job = run('look', project).then((seen) => {
        const known = all()[key]
        if (known) {
          const { marks: _marks, name, missing, ...flags } = seen
          const next = missing ? { ...known, missing } : { ...known, ...flags, name, missing }
          if (JSON.stringify(known) !== JSON.stringify(next)) { all()[key] = next; save(); onChange() }
        }
        return seen
      }).finally(() => looking.delete(key))
      looking.set(key, job)
    }
    return job
  }

  const references = (project) => run('references', project)
  const outdated = (project, items) => run('outdated', project, items)

  const owners = (project) => all()[pathKey(project)]?.owners || null
  // Cerca i sotto-progetti e li ricorda.
  async function scanOwners(project) {
    const found = await run('owners', project)
    if (!found) return owners(project) || []
    await ready(project)
    const known = all()[pathKey(project)]
    if (known && JSON.stringify(known.owners) !== JSON.stringify(found)) {
      known.owners = found
      save()
    }
    return found
  }

  function forget(project) {
    const key = pathKey(project)
    if (!all()[key]) return
    delete all()[key]
    removeIconCopies(key)
    save()
  }

  return { entry, ready, refresh, look, references, outdated, icon, owners, scanOwners, forget }
}

module.exports = { createProjectCache, ICON_SIDE }
