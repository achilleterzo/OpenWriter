// @ts-check

/** @param {unknown} cause */
const backupFailure = (cause) => {
  /** @type {Error & { code: string, cause?: unknown }} */
  const failure = Object.assign(new Error('Could not preserve the outside version; the file was not changed'), { code: 'EXTERNAL_BACKUP_FAILED' })
  failure.cause = cause
  return failure
}

/**
 * Preserves the previous text before a replacement. An unknown base is treated
 * as external: it is safer to keep a possible outside change than to replace it.
 * @param {{ previous: string, next: string, expected?: unknown, force?: boolean, keep?: ((previous: string) => void) | null, keepWhenNotExternal?: boolean, onOptionalFailure?: (error: unknown) => void }} options
 * @returns {boolean} whether the previous text was considered external
 */
function preserveBeforeReplace({ previous, next, expected, force = false, keep = null, keepWhenNotExternal = false, onOptionalFailure = () => {} }) {
  if (previous === next) return false
  const external = force || typeof expected !== 'string' || previous !== expected
  if (!external && !keepWhenNotExternal) return false
  if (!keep) {
    if (external) throw backupFailure(null)
    return false
  }
  try { keep(previous) } catch (error) {
    if (external) throw backupFailure(error)
    onOptionalFailure(error)
  }
  return external
}

module.exports = { backupFailure, preserveBeforeReplace }
