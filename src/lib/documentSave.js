// A failed copy must never reach callers as a saved path or a document to load.
export function saveResult(result, reportBackupFailure) {
  if (!result?.backupFailed) return result
  reportBackupFailure()
  return null
}
