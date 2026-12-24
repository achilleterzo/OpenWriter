// @ts-check
const fs = require('node:fs')
const { writeFileAtomic } = require('./atomic-write.cjs')
const { readPrevious, readMarkdown, preserveBeforeReplace } = require('./preserve-before-replace.cjs')

/**
 * Save through the real path so an atomic rename keeps the symbolic link.
 * @param {string} file
 * @param {string} markdown
 * @param {{ keepPrevious?: ((previous: string, external: boolean) => void) | null, keepWhenNotExternal?: boolean, mustKeepPrevious?: boolean, expectedContent?: string }} [options]
 */
function writeDocument(file, markdown, { keepPrevious, keepWhenNotExternal = false, mustKeepPrevious = false, expectedContent } = {}) {
  const target = readPrevious(() => fs.realpathSync(file)) ?? file
  if (keepPrevious || mustKeepPrevious) {
    const onDisk = readMarkdown(target)
    if (onDisk !== null) {
      preserveBeforeReplace({
        previous: onDisk,
        next: markdown,
        expected: expectedContent,
        force: mustKeepPrevious,
        keep: keepPrevious,
        keepWhenNotExternal,
        onOptionalFailure: (error) => console.error('Previous version was not saved:', error),
      })
    }
  }
  writeFileAtomic(target, markdown)
  return target
}

/**
 * Il file è cambiato sul disco dopo l'ultima lettura o scrittura dell'app? → il testo che c'è sul disco se sì (e non coincide nemmeno con ciò che si sta per scrivere),
 * altrimenti null. `expected` è il contenuto che l'app crede sia sul disco. Senza file, o senza una base (`expected` non è un testo), non c'è nulla da confrontare.
 *
 * @param {string} file
 * @param {unknown} expected
 * @param {string} markdown
 * @returns {string | null}
 */
function diskConflict(file, expected, markdown) {
  if (typeof expected !== 'string') return null
  const onDisk = readMarkdown(file)
  return onDisk !== null && onDisk !== expected && onDisk !== markdown ? onDisk : null
}

module.exports = { writeDocument, diskConflict }
