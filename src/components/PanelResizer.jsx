import { useRef } from 'react'
import { t } from '../i18n/index.js'

const KEY_STEP = 16

/**
 * Maniglia per ridimensionare un pannello. Va messa dentro il pannello (che deve essere `relative`).
 * `side` è il lato del pannello: 'left' = pannello a sinistra (maniglia sul bordo destro), 'right' = pannello a destra, 'bottom' = pannello in
 * basso (maniglia sul bordo superiore: si ridimensiona in altezza, e `width` è l'altezza).
 * Si trascina con il mouse (anche sopra le schede del browser, grazie al pointer capture), si usa con le frecce
 * (Maiusc = passo grande) e un doppio clic ripristina la larghezza predefinita.
 */
export default function PanelResizer({ side, width, min, max, defaultWidth, label, onChange, onCommit }) {
  const drag = useRef(null)
  const vertical = side === 'bottom'
  const growsWith = side === 'left' ? 1 : -1 // verso destra il pannello sinistro cresce, quello destro (o in basso, verso il basso) si restringe
  const position = (event) => (vertical ? event.clientY : event.clientX)
  const cursor = vertical ? 'row-resize' : 'col-resize'

  function begin(event) {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { start: position(event), startWidth: width }
    document.body.style.cursor = cursor
    document.body.style.userSelect = 'none'
  }

  function move(event) {
    if (!drag.current) return
    onChange(drag.current.startWidth + growsWith * (position(event) - drag.current.start))
  }

  function end() {
    if (!drag.current) return
    drag.current = null
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    onCommit()
  }

  function onKeyDown(event) {
    const step = event.shiftKey ? KEY_STEP * 4 : KEY_STEP
    let next = null
    if (event.key === (vertical ? 'ArrowDown' : 'ArrowRight')) next = width + growsWith * step
    else if (event.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) next = width - growsWith * step
    else if (event.key === 'Home') next = min
    else if (event.key === 'End') next = max
    if (next === null) return
    event.preventDefault()
    onChange(next)
    onCommit()
  }

  return (
    <div
      role="separator"
      aria-orientation={vertical ? 'horizontal' : 'vertical'}
      aria-label={label}
      aria-valuenow={Math.round(width)}
      aria-valuemin={min}
      aria-valuemax={Math.round(max)}
      tabIndex={0}
      title={t('Drag to resize, double-click to reset')}
      className={`group absolute z-10 flex touch-none justify-center outline-none ${vertical ? 'inset-x-0 -top-1 h-2 cursor-row-resize items-center' : `inset-y-0 w-2 cursor-col-resize ${side === 'left' ? '-right-1' : '-left-1'}`}`}
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKeyDown}
      onDoubleClick={() => { onChange(defaultWidth); onCommit() }}
    >
      <span className={`bg-transparent transition group-hover:bg-accent-500/70 group-focus-visible:bg-accent-500 ${vertical ? 'h-px w-full group-hover:h-0.5 group-focus-visible:h-0.5' : 'h-full w-px group-hover:w-0.5 group-focus-visible:w-0.5'}`} />
    </div>
  )
}
