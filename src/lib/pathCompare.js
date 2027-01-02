/**
 * Confronto dei percorsi nell'interfaccia (stessa regola di electron/path-compare.cjs): su Windows e macOS le maiuscole non contano,
 * su Linux sì. I percorsi arrivano con "\" o "/" e si confrontano con "/".
 */
export const CASE_INSENSITIVE = typeof navigator !== 'undefined' && /Win|Mac/i.test(navigator.platform || navigator.userAgent || '')

export const normalizeSeparators = (value) => String(value ?? '').replace(/\\/g, '/')

// Forma confrontabile: separatori "/" e, dove serve, minuscolo.
export const pathKey = (value) => {
  const normalized = normalizeSeparators(value)
  return CASE_INSENSITIVE ? normalized.toLowerCase() : normalized
}

export const samePath = (left, right) => Boolean(left) && Boolean(right) && pathKey(left) === pathKey(right)

// `.ow/context.md` e gli altri file di istruzioni, relativi o dentro il progetto, quando i dati del progetto stanno in `dataDirectory`.
export function instructionPath(given, project, dataDirectory) {
  if (!dataDirectory || !given) return given
  const normalized = normalizeSeparators(given)
  const prefix = `${normalizeSeparators(project).replace(/\/$/, '')}/`
  const relative = pathKey(normalized).startsWith(pathKey(prefix)) ? normalized.slice(prefix.length) : normalized
  const name = /^\.ow\/([^/]+\.md)$/i.exec(relative)?.[1]
  return name ? `${normalizeSeparators(dataDirectory)}/${name}` : given
}

// `target` sta sotto `root` (non coincide con esso).
export function isInsidePath(target, root) {
  if (!root || !target) return false
  const base = pathKey(root).replace(/\/$/, '')
  return pathKey(target).startsWith(`${base}/`)
}
