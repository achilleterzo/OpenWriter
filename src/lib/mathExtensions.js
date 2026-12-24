import { Node } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import katex from 'katex'
import 'katex/dist/katex.min.css'

/**
 * Formule LaTeX del Markdown esteso: `$…$` nel testo e `$$…$$` (anche su più righe) in blocco.
 * Nel file restano testo grezzo, riscritto identico al salvataggio (senza queste estensioni i `_` e `*` della formula
 * erano letti come corsivo e scritti `\_`, cambiando la formula); nell'editor si disegnano con KaTeX.
 * Una formula che KaTeX non capisce non rompe nulla: si mostra il testo grezzo in rosso, con l'errore nel suggerimento.
 */
function drawFormula(target, source, displayMode) {
  try {
    katex.render(source, target, { displayMode, throwOnError: true, output: 'html', trust: false, strict: 'ignore' })
    target.classList.remove('ow-math-error')
    target.removeAttribute('title')
  } catch (error) {
    target.textContent = displayMode ? `$$${source}$$` : `$${source}$`
    target.classList.add('ow-math-error')
    target.title = String(error.message || error).replace(/^KaTeX parse error:\s*/, '')
  }
}
const inlineBody = (source) => source.replace(/^\$/, '').replace(/\$$/, '')
const blockBody = (text) => text.replace(/^\s*\$\$/, '').replace(/\$\$\s*$/, '').trim()
const rawText = (node) => (node.content || []).map((child) => child.text || '').join('')

// `$` di apertura seguito da un carattere non spazio, `$` di chiusura preceduto da un non spazio e non seguito da una cifra:
// così "costa $5 e $10" non è una formula.
const INLINE = /^\$(?!\s)(?:\\.|[^$\n\\])+?(?<![\s\\])\$(?!\d)/

export const MathInline = Node.create({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return { source: { default: '', parseHTML: (element) => element.getAttribute('data-math-inline') || '' } }
  },
  parseHTML() { return [{ tag: 'span[data-math-inline]' }] },
  renderHTML({ node }) { return ['span', { 'data-math-inline': node.attrs.source, class: 'ow-math' }, node.attrs.source] },

  markdownTokenName: 'mathInline',
  markdownTokenizer: {
    name: 'mathInline',
    level: 'inline',
    start: (src) => src.indexOf('$'),
    tokenize(src) {
      const match = INLINE.exec(src)
      return match ? { type: 'mathInline', raw: match[0], source: match[0] } : undefined
    },
  },
  parseMarkdown: (token) => ({ type: 'mathInline', attrs: { source: token.source } }),
  renderMarkdown: (node) => node.attrs.source,

  addCommands() {
    return {
      // Formula nel testo: con del testo selezionato lo usa come formula; altrimenti apre subito il campo per scriverla.
      insertMathInline: () => ({ state, tr, dispatch }) => {
        const { from, empty } = state.selection
        const selected = empty ? '' : state.doc.textBetween(from, state.selection.to, ' ').trim()
        const usable = selected && !/[$\n]/.test(selected)
        const node = state.schema.nodes.mathInline.create({ source: `$${usable ? selected : 'x'}$` })
        if (dispatch) {
          dispatch(tr.replaceSelectionWith(node, false).scrollIntoView())
          if (!usable) requestAnimationFrame(() => this.editor.view.nodeDOM(from)?.dispatchEvent(new MouseEvent('dblclick')))
        }
        return true
      },
    }
  },
  // Con la formula selezionata, Invio la apre per modificarla.
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { selection } = editor.state
        if (!(selection instanceof NodeSelection) || selection.node.type.name !== 'mathInline') return false
        editor.view.nodeDOM(selection.from)?.dispatchEvent(new MouseEvent('dblclick'))
        return true
      },
    }
  },

  // Nell'editor la formula è disegnata; un doppio clic la apre per modificarne il testo (Invio o uscita dal campo confermano, Esc annulla).
  addNodeView() {
    return ({ node: initial, editor, getPos }) => {
      let node = initial
      const dom = document.createElement('span')
      dom.className = 'ow-math'
      dom.contentEditable = 'false'
      let editing = false
      const draw = () => { dom.textContent = ''; drawFormula(dom, inlineBody(node.attrs.source), false) }
      const finish = (value) => {
        editing = false
        const source = value == null ? node.attrs.source : value.trim()
        if (value != null && /^\$.+\$$/s.test(source) && source !== node.attrs.source) {
          const pos = getPos()
          if (typeof pos === 'number') editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { source }))
        }
        draw()
        editor.view.focus()
      }
      dom.addEventListener('dblclick', (event) => {
        if (editing || !editor.isEditable) return
        event.preventDefault()
        editing = true
        const input = document.createElement('input')
        input.className = 'ow-math-input'
        input.value = node.attrs.source
        input.size = Math.max(6, input.value.length + 2)
        dom.textContent = ''
        dom.appendChild(input)
        input.focus()
        input.select()
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); finish(input.value) }
          if (e.key === 'Escape') { e.preventDefault(); finish(null) }
        })
        input.addEventListener('blur', () => { if (editing) finish(input.value) })
      })
      draw()
      return {
        dom,
        update(updated) {
          if (updated.type !== node.type) return false
          node = updated
          if (!editing) draw()
          return true
        },
        stopEvent: () => editing,
        ignoreMutation: () => true,
      }
    }
  },
})

// `$$` su una riga (`$$ x $$`) oppure `$$` / formula / `$$` su più righe.
const BLOCK = /^\$\$(?:[ \t]*\n[\s\S]*?\n[ \t]*\$\$|[^\n]*?\$\$)[ \t]*(?:\n|$)/

export const MathBlock = Node.create({
  name: 'mathBlock',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,

  parseHTML() { return [{ tag: 'pre[data-math-block]', preserveWhitespace: 'full' }] },
  renderHTML() { return ['pre', { 'data-math-block': '', class: 'ow-raw-block ow-math-block' }, 0] },

  markdownTokenName: 'mathBlock',
  markdownTokenizer: {
    name: 'mathBlock',
    level: 'block',
    start: (src) => src.search(/(?:^|\n)\$\$/),
    tokenize(src) {
      const offset = src.startsWith('\n') ? 1 : 0
      const match = BLOCK.exec(src.slice(offset))
      return match ? { type: 'mathBlock', raw: src.slice(0, offset + match[0].length), text: match[0].replace(/\s+$/, '') } : undefined
    },
  },
  parseMarkdown: (token) => ({ type: 'mathBlock', content: token.text ? [{ type: 'text', text: token.text }] : [] }),
  renderMarkdown: (node) => rawText(node),

  addCommands() {
    return {
      // Formula in blocco: `$$` / riga vuota / `$$`, con il cursore sulla riga vuota (o il testo selezionato come formula).
      insertMathBlock: () => ({ state, tr, dispatch }) => {
        const { from, empty } = state.selection
        const selected = empty ? '' : state.doc.textBetween(from, state.selection.to, ' ').trim()
        const body = selected && !selected.includes('$') ? selected : ''
        const text = `$$\n${body}\n$$`
        const node = state.schema.nodes.mathBlock.create(null, state.schema.text(text))
        if (dispatch) {
          tr.replaceSelectionWith(node, false)
          let start = null
          tr.doc.descendants((child, pos) => {
            if (child.type === node.type && child.textContent === text && (start === null || Math.abs(pos - from) < Math.abs(start - from))) start = pos
          })
          if (start !== null) tr.setSelection(TextSelection.create(tr.doc, start + 1 + 3 + body.length))
          dispatch(tr.scrollIntoView())
        }
        return true
      },
    }
  },

  // La formula si vede disegnata; il testo grezzo compare (sopra il disegno) solo mentre il cursore è dentro il blocco, o se il blocco è vuoto.
  // Un clic sul disegno porta il cursore nel blocco.
  addNodeView() {
    return ({ node: initial, editor, getPos }) => {
      let node = initial
      const dom = document.createElement('div')
      dom.className = 'ow-math-wrap'
      const pre = document.createElement('pre')
      pre.setAttribute('data-math-block', '')
      pre.className = 'ow-raw-block ow-math-block'
      const preview = document.createElement('div')
      preview.className = 'ow-math-preview'
      preview.contentEditable = 'false'
      dom.append(pre, preview)
      const isOpen = () => {
        const pos = getPos()
        if (typeof pos !== 'number') return false
        const { from, to } = editor.state.selection
        return from <= pos + node.nodeSize && to >= pos
      }
      const refresh = () => {
        const body = blockBody(node.textContent)
        dom.classList.toggle('ow-math-open', !body || isOpen())
      }
      const draw = () => {
        preview.textContent = ''
        const body = blockBody(node.textContent)
        preview.hidden = !body
        if (body) drawFormula(preview, body, true)
        refresh()
      }
      preview.addEventListener('mousedown', (event) => {
        if (!editor.isEditable) return
        event.preventDefault()
        const pos = getPos()
        if (typeof pos === 'number') editor.chain().focus().setTextSelection(pos + 1 + node.content.size).run()
      })
      editor.on('selectionUpdate', refresh)
      draw()
      return {
        dom,
        contentDOM: pre,
        update(updated) {
          if (updated.type.name !== 'mathBlock') return false
          node = updated
          draw()
          return true
        },
        // Il disegno sotto il testo non è una modifica del documento.
        ignoreMutation: (mutation) => preview.contains(mutation.target) || (mutation.type === 'attributes' && mutation.target === dom),
        destroy: () => { editor.off('selectionUpdate', refresh) },
      }
    }
  },
})
