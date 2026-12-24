/**
 * Fusione a tre vie di sequenze di blocchi (paragrafi, titoli, elenchi…): serve quando un documento aperto e modificato nell'editor cambia anche su disco
 * (un altro programma, un agente). Funzione pura, senza editor né file: lavora su sequenze di elementi confrontabili.
 *
 *   · `base`   — com'era il documento l'ultima volta che l'app e il disco coincidevano;
 *   · `mine`   — ora, nell'editor;
 *   · `theirs` — ora, sul disco.
 *
 * Per ogni tratto: se è cambiato da una parte sola si prende quella, se è cambiato nello stesso modo da entrambe si tiene, se è cambiato in modo diverso
 * da entrambe è un conflitto. Niente si perde: nel conflitto il risultato tiene la versione dell'editor e riporta anche quella del disco.
 * Due tratti cambiati senza un blocco rimasto uguale in mezzo contano come un tratto solo (scelta prudente: meglio un conflitto in più di una fusione sbagliata).
 */
// @ts-check
/**
 * @template T
 * @typedef {{ from: number, to: number, mineFrom: number, mineTo: number, base: T[], theirs: T[] }} TheirsRegion
 */
/**
 * @template T
 * @typedef {TheirsRegion<T> & { mine: T[] }} Conflict
 */

const MAX_MATRIX_CELLS = 4_000_000
// Oltre questo numero di differenze (inserimenti + cancellazioni) il confronto veloce rinuncia e si ripiega sulla matrice, se ci sta.
const MAX_EDITS = 1500

/**
 * @template T
 * @param {T[]} left
 * @param {T[]} right
 * @param {(a: T, b: T) => boolean} equal
 */
const sameItems = (left, right, equal) => left.length === right.length && left.every((item, index) => equal(item, right[index]))

// Algoritmo di Myers: costa in proporzione alle differenze, non alla lunghezza (pochi cambi sparsi in un documento lungo). → [[indice in a, indice in b]] o null se le differenze sono troppe.
/**
 * @template T
 * @param {T[]} a
 * @param {T[]} b
 * @param {(x: T, y: T) => boolean} equal
 * @returns {[number, number][] | null}
 */
function myers(a, b, equal) {
  const n = a.length
  const m = b.length
  const max = Math.min(n + m, MAX_EDITS)
  const offset = max + 1
  let v = new Int32Array(2 * max + 3)
  const trace = []
  let found = -1
  for (let d = 0; d <= max && found < 0; d += 1) {
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1
      let y = x - k
      while (x < n && y < m && equal(a[x], b[y])) { x += 1; y += 1 }
      v[offset + k] = x
      if (x >= n && y >= m) { found = d; break }
    }
    trace.push(v.slice())
  }
  if (found < 0) return null
  /** @type {[number, number][]} */
  const pairs = []
  let x = n
  let y = m
  for (let d = found; d > 0; d -= 1) {
    const before = trace[d - 1]
    const k = x - y
    const previousK = k === -d || (k !== d && before[offset + k - 1] < before[offset + k + 1]) ? k + 1 : k - 1
    const previousX = before[offset + previousK]
    const previousY = previousX - previousK
    while (x > previousX && y > previousY) { x -= 1; y -= 1; pairs.push([x, y]) }
    x = previousX
    y = previousY
  }
  while (x > 0 && y > 0) { x -= 1; y -= 1; pairs.push([x, y]) }
  return pairs
}

// Per ogni indice di `a`, l'indice di `b` con cui coincide nella sottosequenza comune più lunga (-1 se non coincide). Prefisso e suffisso uguali si abbinano senza matrice;
// se il tratto in mezzo è troppo grande per la matrice resta tutto non abbinato (quindi cambiato).
/**
 * @template T
 * @param {T[]} a
 * @param {T[]} b
 * @param {(x: T, y: T) => boolean} equal
 * @returns {number[]}
 */
function matches(a, b, equal) {
  const map = new Array(a.length).fill(-1)
  let start = 0
  while (start < a.length && start < b.length && equal(a[start], b[start])) { map[start] = start; start += 1 }
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && equal(a[endA - 1], b[endB - 1])) { endA -= 1; endB -= 1; map[endA] = endB }
  const rows = endA - start
  const columns = endB - start
  if (!rows || !columns) return map
  const pairs = myers(a.slice(start, endA), b.slice(start, endB), equal)
  if (pairs) {
    for (const [i, j] of pairs) map[start + i] = start + j
    return map
  }
  if (rows * columns > MAX_MATRIX_CELLS) return map
  const width = columns + 1
  const table = new Uint32Array((rows + 1) * width)
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = columns - 1; j >= 0; j -= 1) {
      table[i * width + j] = equal(a[start + i], b[start + j]) ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
    }
  }
  let i = 0
  let j = 0
  while (i < rows && j < columns) {
    if (equal(a[start + i], b[start + j])) { map[start + i] = start + j; i += 1; j += 1 } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i += 1
    else j += 1
  }
  return map
}

// Per ogni indice di `a`, l'indice di `b` con cui coincide (-1 se non coincide): lo stesso abbinamento che usa la fusione, per chi deve solo sapere quali blocchi sono cambiati.
export const matchSequences = matches

/**
 * → { merged, conflicts, fromTheirs, identical }
 *   merged     — i blocchi del risultato (nei conflitti, quelli dell'editor);
 *   conflicts  — [{ from, to, mineFrom, mineTo, base, mine, theirs }]: `from`–`to` è l'intervallo di `merged` che contiene la versione dell'editor del tratto in conflitto
 *                (vuoto se l'editor lo ha tolto, con `from === to`), `mineFrom`–`mineTo` quello dei blocchi dell'editor (`mine`) stesso; `base`, `mine` e `theirs` sono
 *                i blocchi dei tre testi in quel tratto;
 *   fromTheirs — [{ from, to, mineFrom, mineTo, base, theirs }]: i tratti cambiati solo sul disco e presi da lì (in `merged` stanno in `from`–`to`; al loro posto
 *                nell'editor c'erano i blocchi `mineFrom`–`mineTo`);
 *   identical  — vero se editor e disco coincidono (niente da fondere).
 * `equal` confronta due blocchi (di norma `a.eq(b)` dei nodi dell'editor o `===` sul testo).
 *
 * @template T
 * @param {T[]} base
 * @param {T[]} mine
 * @param {T[]} theirs
 * @param {(a: T, b: T) => boolean} [equal]
 * @returns {{ merged: T[], conflicts: Conflict<T>[], fromTheirs: TheirsRegion<T>[], identical: boolean }}
 */
export function merge3(base, mine, theirs, equal = (left, right) => left === right) {
  if (sameItems(mine, theirs, equal)) return { merged: mine.slice(), conflicts: [], fromTheirs: [], identical: true }
  const mineMap = matches(base, mine, equal)
  const theirsMap = matches(base, theirs, equal)
  /** @type {T[]} */
  const merged = []
  /** @type {Conflict<T>[]} */
  const conflicts = []
  /** @type {TheirsRegion<T>[]} */
  const fromTheirs = []
  let b = 0
  let m = 0
  let t = 0

  /**
   * @param {number} baseEnd
   * @param {number} mineEnd
   * @param {number} theirsEnd
   */
  function region(baseEnd, mineEnd, theirsEnd) {
    const baseRegion = base.slice(b, baseEnd)
    const mineRegion = mine.slice(m, mineEnd)
    const theirsRegion = theirs.slice(t, theirsEnd)
    const mineSame = sameItems(mineRegion, baseRegion, equal)
    const theirsSame = sameItems(theirsRegion, baseRegion, equal)
    if (mineSame && theirsSame) merged.push(...mineRegion)
    else if (mineSame) {
      fromTheirs.push({ from: merged.length, to: merged.length + theirsRegion.length, mineFrom: m, mineTo: mineEnd, base: baseRegion, theirs: theirsRegion })
      merged.push(...theirsRegion)
    } else if (theirsSame || sameItems(mineRegion, theirsRegion, equal)) merged.push(...mineRegion)
    else {
      conflicts.push({ from: merged.length, to: merged.length + mineRegion.length, mineFrom: m, mineTo: mineEnd, base: baseRegion, mine: mineRegion, theirs: theirsRegion })
      merged.push(...mineRegion)
    }
    b = baseEnd
    m = mineEnd
    t = theirsEnd
  }

  // I blocchi della base rimasti uguali in entrambi i testi separano un tratto dal successivo.
  for (let index = 0; index < base.length; index += 1) {
    if (mineMap[index] < 0 || theirsMap[index] < 0) continue
    region(index, mineMap[index], theirsMap[index])
    merged.push(mine[mineMap[index]])
    b = index + 1
    m = mineMap[index] + 1
    t = theirsMap[index] + 1
  }
  region(base.length, mine.length, theirs.length)
  return { merged, conflicts, fromTheirs, identical: false }
}
