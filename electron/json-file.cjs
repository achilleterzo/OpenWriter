const fs = require('node:fs')
const path = require('node:path')

const reported = new Set()

function preserveCorruptFile(file, error, { label = file, logger = console.error } = {}) {
  if (!fs.existsSync(file)) return null
  let backup = `${file}.corrupt`
  for (let suffix = 1; fs.existsSync(backup); suffix += 1) backup = `${file}.corrupt.${suffix}`
  try {
    fs.copyFileSync(file, backup)
  } catch (copyError) {
    logger(`Corrupt ${label} could not be preserved: ${copyError.message}`)
    return null
  }
  if (!reported.has(file)) {
    reported.add(file)
    logger(`Corrupt ${label} was preserved at ${path.basename(backup)}: ${error.message}`)
  }
  return backup
}

function readJsonFile(file, fallback, options = {}) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (options.isValid && !options.isValid(parsed)) throw new Error('unexpected JSON shape')
    return parsed
  } catch (error) {
    if (error.code !== 'ENOENT') preserveCorruptFile(file, error, options)
    return fallback
  }
}

module.exports = { preserveCorruptFile, readJsonFile }
