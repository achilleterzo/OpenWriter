const path = require('node:path')
const { t } = require('./i18n.cjs')
const { createMemoryStore } = require('./memory-store.cjs')

const EVERYWHERE = ''
const sameText = (value) => String(value ?? '').toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * La memoria globale: ciò che vale oltre il singolo progetto, nei dati dell'applicazione (`global-memory/.ow/memory.json`), con lo stesso ciclo di vita
 * di quella di progetto. Rispetta gli spazi di lavoro: una voce nasce nello spazio attivo e si vede lì (e con «Tutti»), oppure vale ovunque (`workspace: ''`).
 * Non ha file collegati: non appartiene a un progetto.
 */
const globalMemoryDirectory = (dataDirectory) => path.join(dataDirectory, 'global-memory')

/**
 * Le due memorie viste come una: le voci globali visibili portano `scope: 'global'`, `workspace` e `workspaceName`. Le operazioni per identificativo
 * vanno all'archivio che ha la voce; `update` con `scope` la sposta dall'uno all'altro.
 */
function createCombinedMemory({ project, dataDirectory, workspaces }) {
  const global = createMemoryStore({ getProjectPath: () => globalMemoryDirectory(dataDirectory()) })
  const activeId = () => { const id = workspaces.active(); return id === 'all' ? EVERYWHERE : id }
  const visible = (entry) => !entry.workspace || !activeId() || entry.workspace === activeId()
  const present = (entry) => ({ ...entry, files: [], origin: '', scope: 'global', workspace: entry.workspace || EVERYWHERE, workspaceName: entry.workspace ? workspaces.get(entry.workspace)?.name || '' : '' })
  const globalList = () => global.list().filter(visible).map(present)
  const isGlobal = (id) => Boolean(id) && global.list().some((entry) => entry.id === id)

  const list = () => [...project.list(), ...globalList()]

  const forGlobal = ({ scope: _scope, files: _files, everywhere, workspace, ...entry }) => ({ ...entry, workspace: everywhere ? EVERYWHERE : workspace ?? activeId() })
  const targetsGlobal = (entry) => entry.scope === 'global' || isGlobal(entry.supersedes)

  function add(entry = {}) {
    return targetsGlobal(entry) ? present(global.add(forGlobal(entry))) : project.add(entry)
  }

  function propose(proposal = {}) {
    // Ciò che è già nell'altra memoria non si ripropone.
    const toGlobal = targetsGlobal(proposal)
    const other = (toGlobal ? project.list() : globalList()).find((entry) => sameText(entry.text) === sameText(proposal.text))
    if (other) return { duplicate: other }
    if (!toGlobal) return project.propose(proposal)
    const result = global.propose(forGlobal(proposal))
    return result.entry ? { entry: present(result.entry) } : { duplicate: present(result.duplicate) }
  }

  // Sposta una voce valida (o una proposta) nell'altra memoria, con la sua storia; i file collegati restano solo nel progetto.
  function move(id, scope) {
    const from = scope === 'global' ? project : global
    const entry = from.list().find((item) => item.id === id)
    if (!entry) throw new Error(t('Memory entry not found'))
    if (entry.status && entry.status !== 'proposed') throw new Error(t('Only current entries can be moved'))
    const to = scope === 'global' ? global : project
    const copy = { title: entry.title, text: entry.text, author: entry.author, source: entry.source, ...(scope === 'global' ? { workspace: activeId() } : {}) }
    const moved = to.add(copy, { proposed: entry.status === 'proposed' })
    from.remove(id)
    return scope === 'global' ? present(moved) : moved
  }

  function update(id, changes = {}) {
    const inGlobal = isGlobal(id)
    if (changes.scope && (changes.scope === 'global') !== inGlobal) return move(id, changes.scope)
    if (!inGlobal) return project.update(id, changes)
    const { scope: _scope, files: _files, everywhere, ...rest } = changes
    return present(global.update(id, { ...rest, ...(everywhere === undefined ? {} : { workspace: everywhere ? EVERYWHERE : activeId() }) }))
  }

  const remove = (id) => (isGlobal(id) ? global.remove(id) : project.remove(id))

  return { list, add, propose, update, remove }
}

module.exports = { createCombinedMemory, globalMemoryDirectory }
