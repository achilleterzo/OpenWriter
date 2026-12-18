import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Markdown } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'
import { commandQuery, filterCommands } from '../lib/chatCommands.js'

// Markdown ristretto per il campo della chat: grassetto, corsivo, barrato, codice in linea, link e liste.
// Titoli, citazioni, blocchi di codice e linee orizzontali sono disattivati (incollati, diventano testo normale).
// Nessuna barra degli strumenti: si scrive con le scorciatoie Markdown standard ("- " o "1. " per le liste, **grassetto**, *corsivo*, `codice`).
const EXTENSIONS = [
  StarterKit.configure({
    heading: false,
    blockquote: false,
    codeBlock: false,
    horizontalRule: false,
    link: { openOnClick: false, autolink: false, linkOnPaste: false },
  }),
  Markdown,
]

// Evidenzia il comando a inizio messaggio («/compact», «/action/correggi»…) quando è uno dei comandi noti, così si riconosce prima di inviare.
// `getNames` legge i nomi dall'elenco corrente: le decorazioni si ricalcolano a ogni transazione.
const commandHighlight = (getNames) => Extension.create({
  name: 'commandHighlight',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey('commandHighlight'),
      props: {
        decorations(state) {
          const first = state.doc.firstChild
          if (!first || first.type.name !== 'paragraph') return null
          const match = /^\/(\S+)/.exec(first.textContent)
          if (!match || !getNames().includes(match[1])) return null
          return DecorationSet.create(state.doc, [Decoration.inline(1, 1 + match[0].length, { class: 'chat-command' })])
        },
      },
    })]
  },
})

// Testo che sembra Markdown (liste, titoli, enfasi, codice, link): solo allora l'incolla lo interpreta, altrimenti resta testo semplice.
const MARKDOWN_HINT = /(^|\n)\s*([-*+]|\d+[.)])\s+\S|(^|\n)#{1,6}\s+\S|\*\*[^*\n]+\*\*|__[^_\n]+__|(^|[^*\w])\*[^*\s][^*\n]*\*|~~[^~\n]+~~|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)/

// Il testo di un titolo incollato si tiene come paragrafo in grassetto, per non perdere la gerarchia visiva del testo copiato.
const flattenHeadings = (markdown) => markdown.replace(/^#{1,6}\s+(.+)$/gm, '**$1**')

// Il campo è "vuoto" per il segnaposto solo se non c'è nulla, nemmeno la struttura: una lista appena iniziata (solo il pallino) ha già un blocco.
const isBlank = (editor) => editor.state.doc.childCount === 1 && editor.state.doc.firstChild.type.name === 'paragraph' && editor.state.doc.firstChild.content.size === 0

const ChatComposer = forwardRef(function ChatComposer({ placeholder, onEmptyChange, onChange, onSend, onPasteImages, onAcceptSuggestion, hasSuggestion, commands = [], onCommand }, ref) {
  const [blank, setBlank] = useState(true)
  // Completamento dei comandi («/…» a inizio messaggio): `typed` è il testo cercato (null = nessun comando in scrittura), `dismissed` lo ricorda se l'utente ha premuto Esc.
  const [typed, setTyped] = useState(null)
  const [dismissed, setDismissed] = useState(false)
  const [selected, setSelected] = useState(0)
  const matches = typed !== null && !dismissed ? filterCommands(commands, typed) : []
  const namesRef = useRef([])
  namesRef.current = commands.map((command) => command.name)
  const handlers = useRef({})
  handlers.current = { onEmptyChange, onChange, onSend, onPasteImages, onAcceptSuggestion, hasSuggestion, matches, selected, onCommand }

  const editor = useEditor({
    extensions: [...EXTENSIONS, commandHighlight(() => namesRef.current)],
    editorProps: {
      attributes: { class: 'chat-composer-content', 'aria-label': placeholder || '', role: 'textbox', 'aria-multiline': 'true' },
      handlePaste(view, event) {
        // Un'immagine incollata diventa un allegato.
        // Una cattura dello schermo può arrivare solo tra gli elementi degli appunti (non tra i file): si guardano entrambi.
        const data = event.clipboardData
        const fromItems = Array.from(data?.items || []).filter((item) => item.kind === 'file' && item.type.startsWith('image/')).map((item) => item.getAsFile()).filter(Boolean)
        const fromFiles = Array.from(data?.files || []).filter((file) => file.type.startsWith('image/'))
        const images = fromFiles.length ? fromFiles : fromItems
        if (images.length) {
          event.preventDefault()
          handlers.current.onPasteImages?.(images)
          return true
        }
        // Testo semplice che contiene Markdown: si interpreta. Con HTML (copiato da una pagina) decide l'editor, che scarta ciò che lo schema non ammette.
        const html = event.clipboardData?.getData('text/html')
        const plain = event.clipboardData?.getData('text/plain') || ''
        if (html || !MARKDOWN_HINT.test(plain)) return false
        event.preventDefault()
        editorRef.current?.chain().focus().insertContent(flattenHeadings(plain), { contentType: 'markdown' }).run()
        return true
      },
      handleKeyDown(view, event) {
        if (event.isComposing) return false
        const current = editorRef.current
        const { hasSuggestion: suggested, onAcceptSuggestion: accept, onSend: send, matches: open, selected: chosen } = handlers.current
        // Con la lista dei comandi aperta, frecce, Invio, Tab ed Esc governano la lista (Invio non invia il messaggio).
        if (open.length && !event.ctrlKey && !event.metaKey && !event.altKey) {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setSelected((now) => (now + (event.key === 'ArrowDown' ? 1 : open.length - 1)) % open.length)
            return true
          }
          if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) {
            event.preventDefault()
            chooseRef.current?.(open[Math.min(chosen, open.length - 1)])
            return true
          }
          if (event.key === 'Escape') { event.preventDefault(); setDismissed(true); return true }
        }
        // Con la casella vuota, una freccia o Tab accettano il prompt suggerito dall'assistente.
        if (suggested && current && isBlank(current) && ['ArrowLeft', 'ArrowRight', 'Tab'].includes(event.key) && !event.shiftKey) {
          event.preventDefault()
          accept?.()
          return true
        }
        if (event.key !== 'Enter' || event.shiftKey || event.altKey) return false
        const withModifier = event.ctrlKey || event.metaKey
        // In una lista Invio crea la voce successiva (e su una voce vuota esce dalla lista): si invia con Ctrl+Invio o con il pulsante.
        if (!withModifier && current?.isActive('listItem')) return false
        event.preventDefault()
        // Con il modificatore (Ctrl/Cmd+Invio) il chiamante sa che il messaggio è «subito»: mentre l'assistente lavora aggiorna la risposta in corso.
        send?.(withModifier ? 'now' : undefined)
        return true
      },
    },
    onUpdate({ editor: updated }) {
      setBlank(isBlank(updated))
      const query = commandQuery(updated.getText())
      setTyped((now) => { if (now !== query) { setDismissed(false); setSelected(0) } return query })
      handlers.current.onEmptyChange?.(updated.isEmpty)
      handlers.current.onChange?.()
    },
  })

  const editorRef = useRef(null)
  editorRef.current = editor
  // Scelta di un comando: un'azione (prompt) mette il suo testo nel campo, da rileggere; un comando dell'app si esegue e svuota il campo.
  const chooseRef = useRef(null)
  chooseRef.current = (command) => {
    const current = editorRef.current
    if (!current || !command) return
    // Un'azione mette il suo testo; un comando «insert» mette il comando stesso (si espande all'invio); un comando nativo si esegue e svuota il campo.
    if (command.kind === 'prompt') current.commands.setContent(command.prompt, { contentType: 'markdown', emitUpdate: true })
    else if (command.kind === 'insert') current.commands.setContent(`/${command.name} `, { emitUpdate: true })
    else current.commands.clearContent(true)
    current.commands.focus('end')
    setTyped(null)
    if (command.kind === 'command') handlers.current.onCommand?.(command)
  }

  useImperativeHandle(ref, () => ({
    // Il serializzatore protegge con "\" i caratteri speciali del testo (snake\_case, 2\*3): al modello si manda quello che l'utente ha scritto.
    getMarkdown: () => (editor && !editor.isEmpty ? editor.getMarkdown().trim().replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, '$1') : ''),
    setValue(markdown) {
      if (!editor) return
      editor.commands.setContent(markdown ? flattenHeadings(String(markdown)) : '', { contentType: 'markdown', emitUpdate: true })
    },
    focus: () => editor?.commands.focus('end'),
  }), [editor])

  useEffect(() => { handlers.current.onEmptyChange?.(true) }, [])

  return (
    <div className="chat-composer relative min-h-0 flex-1 rounded-md border border-slate-700 bg-slate-800 text-sm text-slate-100 focus-within:border-accent-400">
      {blank && placeholder && <span aria-hidden="true" className="pointer-events-none absolute left-3 right-3 top-2 truncate text-slate-500">{placeholder}</span>}
      {matches.length > 0 && (
        <ul role="listbox" aria-label="/" className="absolute bottom-full left-0 right-0 z-30 mb-1 max-h-56 overflow-y-auto rounded-md border border-slate-700 bg-slate-900 py-1 shadow-lg">
          {matches.map((command, index) => (
            <li key={command.id} role="option" aria-selected={index === selected}>
              <button type="button" tabIndex={-1} className={`flex w-full items-baseline gap-2 px-2.5 py-1 text-left text-xs ${index === selected ? 'bg-slate-800 text-slate-50' : 'text-slate-300 hover:bg-slate-800'}`} onMouseDown={(event) => { event.preventDefault(); chooseRef.current?.(command) }} onMouseEnter={() => setSelected(index)}>
                <span className="shrink-0 font-mono text-accent-400">/{command.name}</span>
                <span className="min-w-0 truncate text-slate-500">{command.kind === 'command' ? command.description : command.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <EditorContent editor={editor} />
    </div>
  )
})

export default ChatComposer
