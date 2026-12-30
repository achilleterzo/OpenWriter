import { useEffect } from 'react'
import { t } from '../i18n/index.js'
import { runExportCommand } from '../lib/documentExport.js'

const electronAPI = window.electronAPI

// Gestisce i comandi di menu relativi ai documenti, applicandoli alla scheda attiva.
export default function useDocumentFileCommands({ activeTab, getEditor, workspace, onStatusChange, onSelectAll, onExportDocuments }) {
  useEffect(() => {
    if (!electronAPI) return undefined

    return electronAPI.onDocumentCommand(async (command) => {
      try {
        if (command === 'select-all') return onSelectAll?.()
        if (command === 'find' || command === 'replace') return workspace.requestFind(command === 'replace')
        if (command === 'new') return workspace.newTab()
        if (command === 'close-tab') return activeTab && workspace.closeTab(activeTab.id)
        if (command === 'open') {
          const document = await electronAPI.openDocument()
          if (document) await workspace.openLoaded(document)
          return undefined
        }

        if (command === 'export-documents') return onExportDocuments?.()
        if (command === 'extract-markdown-images') return workspace.extractImages(null, activeTab?.filePath || activeTab?.sourcePath || null)

        // Il lettore testuale salva il testo del suo campo; gli altri comandi di documento (esportazioni, stampa) non lo riguardano.
        if (activeTab?.kind === 'text') {
          if ((command === 'save' || command === 'save-as') && await workspace.saveText(activeTab.id, { saveAs: command === 'save-as' })) onStatusChange(t('Saved'))
          return undefined
        }
        const editor = activeTab && getEditor(activeTab.id)
        if (!editor) return undefined

        if (command === 'save' || command === 'save-as') {
          // Stesso salvataggio del pulsante nella barra: con modifiche dell'assistente da rivedere chiede conferma e le accetta.
          if (await workspace.saveWithReview(activeTab.id, { saveAs: command === 'save-as' })) onStatusChange(t('Saved'))
        }

        await runExportCommand(command, editor, { documentPath: activeTab.filePath || activeTab.sourcePath || null, name: activeTab.title }, onStatusChange)
      } catch (error) {
        console.error(error)
        onStatusChange(t('The operation failed'))
      }
      return undefined
    })
  }, [activeTab, getEditor, workspace, onStatusChange, onSelectAll, onExportDocuments])
}
