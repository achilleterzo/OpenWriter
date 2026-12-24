// @ts-check
const fs = require('node:fs')
const { isUtf8 } = require('node:buffer')

/** @param {unknown} cause */
const backupFailure = (cause) => {
  /** @type {Error & { code: string, cause?: unknown }} */
  const failure = Object.assign(new Error('Could not preserve the outside version; the file was not changed'), { code: 'EXTERNAL_BACKUP_FAILED' })
  failure.cause = cause
  return failure
}

/** Only a missing file is safe to create without a copy.
 * @template T
 * @param {() => T} read
 * @returns {T | null}
 */
function readPrevious(read) {
  try { return read() } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null
    throw backupFailure(error)
  }
}

/** @param {string} file */
function readMarkdown(file) {
  const bytes = readPrevious(() => fs.readFileSync(file))
  if (!bytes) return null
  if (!isUtf8(bytes)) throw backupFailure(new Error('Invalid UTF-8'))
  return bytes.toString('utf8')
}

/**
 * Preserves the previous text before a replacement. An unknown base is treated
 * as external: it is safer to keep a possible outside change than to replace it.
 * @param {{ previous: string, next: string, expected?: unknown, force?: boolean, keep?: ((previous: string, external: boolean) => void) | null, keepWhenNotExternal?: boolean, onOptionalFailure?: (error: unknown) => void }} options
 */
function preserveBeforeReplace({ previous, next, expected, force = false, keep = null, keepWhenNotExternal = false, onOptionalFailure = () => {} }) {
  if (previous === next) return
  const external = force || typeof expected !== 'string' || previous !== expected
  if (!external && !keepWhenNotExternal) return
  if (!keep) {
    if (external) throw backupFailure(null)
    return
  }
  try { keep(previous, external) } catch (error) {
    if (external) throw backupFailure(error)
    onOptionalFailure(error)
  }
}

module.exports = { backupFailure, preserveBeforeReplace, readPrevious, readMarkdown }
