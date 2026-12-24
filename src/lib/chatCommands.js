/**
 * Comandi della chat: si scrivono con «/» all'inizio del messaggio, con completamento. Tre famiglie, con un prefisso che evita conflitti:
 * - `/nome`: comandi nativi dell'app. `kind: 'command'` si esegue subito (`/compact`); `kind: 'insert'` mette il comando nel campo e si espande all'invio
 *   (`/ai-check`: il prompt lungo resta nascosto, l'utente può aggiungere solo del contesto dopo il comando);
 * - `/action/nome`: un'azione rapida o di progetto; scegliendola il suo testo entra nel campo, da rileggere e modificare prima di inviare;
 * - `/skill/skill/azione`: un'azione di una skill ATTIVA (le skill spente non si offrono); stesso comportamento delle azioni.
 * Per scrivere un messaggio che comincia con «/» basta raddoppiarlo («//compact»): non è un comando.
 */

const slug = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

// Elenco dei comandi: [{ id, name, label, description, kind, prompt?, source }]. I nomi sono unici (negli spazi dei nomi action/ e skill/ un doppione prende un numero).
export function buildCommands({ system = [], quickActions = [], skills = [] }) {
  const used = new Set()
  const unique = (base) => {
    let candidate = base
    for (let number = 2; used.has(candidate); number += 1) candidate = `${base}-${number}`
    used.add(candidate)
    return candidate
  }
  const list = []
  for (const command of system) list.push({ ...command, name: unique(command.name), kind: command.kind || 'command', source: 'system' })
  for (const action of quickActions) list.push({ id: `quick:${action.id}`, name: unique(`action/${slug(action.label) || 'action'}`), label: action.label, description: action.prompt, kind: 'prompt', prompt: action.prompt, source: action.isProject ? 'project' : 'quick' })
  for (const skill of skills) {
    for (const action of skill.actions || []) list.push({ id: `skill:${skill.id}:${action.label}`, name: unique(`skill/${slug(skill.name) || 'skill'}/${slug(action.label) || 'action'}`), label: action.label, description: `${skill.name}: ${action.prompt}`, kind: 'prompt', prompt: action.prompt, source: 'skill' })
  }
  return list
}

// Il testo è un comando in scrittura? «/» + caratteri senza spazi (le barre interne separano lo spazio dei nomi), su una riga sola, e non «//». → il testo cercato o null.
export function commandQuery(text) {
  const match = /^\/(?!\/)(\S*)$/.exec(String(text || ''))
  return match ? match[1].toLowerCase() : null
}

// I comandi che corrispondono a quanto scritto: prima quelli che cominciano così, poi quelli che lo contengono (nel nome o nell'etichetta).
export function filterCommands(commands, query) {
  const needle = String(query || '').toLowerCase()
  if (!needle) return commands
  const starts = commands.filter((command) => command.name.startsWith(needle))
  const contains = commands.filter((command) => !command.name.startsWith(needle) && (command.name.includes(needle) || slug(command.label).includes(slug(needle))))
  return [...starts, ...contains]
}

// Il messaggio comincia con un comando che si espande all'invio? → { name, extra } (extra = il contesto scritto dopo il comando), altrimenti null.
export function parseInsertedCommand(text, names) {
  const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(String(text || '').trim())
  return match && names.includes(match[1]) ? { name: match[1], extra: (match[2] || '').trim() } : null
}
