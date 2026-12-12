const fs = require('fs')
const path = require('path')
const { writeFileAtomic } = require('./atomic-write.cjs')

/**
 * L'ultima cartella usata nelle finestre "Sfoglia" / "Apri" / "Salva con nome", una per progetto e per genere di scelta (documenti, immagini, allegati…): riaprendo la finestra si riparte da lì.
 * Sta in un file suo nella cartella dei dati dell'app, non nel progetto (è un comodo di questo computer, non parte del progetto).
 *
 *   folderFor(project, fallback, kind)   la cartella ricordata per quel progetto se esiste ancora, altrimenti `fallback`
 *   remember(project, picked, kind)      ricorda la cartella di ciò che si è scelto: per un file la sua cartella, per una cartella la sua cartella madre
 *                                     (così la finestra la mostra tra le altre e si vede quella appena scelta)
 *   Senza progetto (`project` vuoto) c'è una cartella sola per tutte le finestre senza progetto.
 */
function createDialogFolders({ file }) {
  let data = null
  const keyOf = (project, kind = '') => `${project ? path.resolve(String(project)).toLowerCase() : ''}|${kind}`
  const load = () => {
    if (data) return data
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
      data = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch {
      data = {}
    }
    return data
  }
  const isFolder = (target) => { try { return fs.statSync(target).isDirectory() } catch { return false } }

  return {
    folderFor(project, fallback, kind) {
      const saved = load()[keyOf(project, kind)]
      return typeof saved === 'string' && isFolder(saved) ? saved : fallback
    },
    remember(project, picked, kind) {
      if (!picked || !path.isAbsolute(String(picked))) return
      const target = path.resolve(String(picked))
      const folder = path.dirname(target)
      if (!isFolder(folder)) return
      const current = load()
      if (current[keyOf(project, kind)] === folder) return
      current[keyOf(project, kind)] = folder
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        writeFileAtomic(file, JSON.stringify(current, null, 2))
      } catch (error) {
        console.error('Cartella delle finestre non salvata:', error.message)
      }
    },
  }
}

module.exports = { createDialogFolders }
