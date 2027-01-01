import { createContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronRight } from 'lucide-react'

// Apre un menu contestuale: openMenu({ x, y, items }). Fornito da App, usato da chi vuole un menu.
export const ContextMenuContext = createContext(() => {})

export const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform)
export const modKey = isMac ? '⌘' : 'Ctrl+'

const isActionable = (item) => !item.separator && !item.disabled

/**
 * Menu contestuale disegnato dall'app: angoli squadrati e bordo sottile, come i menu classici di Windows, nei colori del tema.
 * Item: { label, hint?, bold?, danger?, disabled?, separator?, onClick } oppure { label, items: [{ label, checked?, onClick }] } per un sottomenu
 * (un livello solo: si apre col puntatore, con Invio o con la freccia destra; si chiude con la freccia sinistra o Esc).
 * Il focus resta dov'era (editor o campo di testo), così Taglia / Incolla / Sostituisci agiscono sull'elemento giusto.
 */
export default function ContextMenu({ x, y, items, above = false, onClose }) {
  const ref = useRef(null)
  const panelRef = useRef(null)
  const submenuRef = useRef(null)
  const [position, setPosition] = useState({ left: x, top: y })
  const [active, setActive] = useState(-1)
  const activeRef = useRef(-1)
  activeRef.current = active
  // Il sottomenu aperto: { index (della voce che lo apre), rect (di quella voce) }, e la voce evidenziata al suo interno.
  const [submenu, setSubmenu] = useState(null)
  const submenuState = useRef(null)
  submenuState.current = submenu
  const [subActive, setSubActive] = useState(-1)
  const subActiveRef = useRef(-1)
  subActiveRef.current = subActive
  const [subPosition, setSubPosition] = useState({ left: 0, top: 0 })

  const openSubmenu = (index, first = false) => {
    const button = panelRef.current?.querySelector(`[data-menu-index="${index}"]`)
    if (!button) return
    setSubmenu({ index, rect: button.getBoundingClientRect() })
    setSubActive(first ? 0 : -1)
  }

  // Resta dentro la finestra anche se aperto vicino al bordo.
  useLayoutEffect(() => {
    const { width, height } = panelRef.current.getBoundingClientRect()
    // `above`: y è il bordo inferiore del menu (aperto sopra un pulsante in fondo alla finestra), non quello superiore.
    const top = above ? y - height : y
    setPosition({ left: Math.max(4, Math.min(x, window.innerWidth - width - 4)), top: Math.max(4, Math.min(top, window.innerHeight - height - 4)) })
    setSubmenu(null)
  }, [x, y, items, above])

  // Il sottomenu sta a destra della voce; se non c'è posto, a sinistra.
  useLayoutEffect(() => {
    if (!submenu || !submenuRef.current) return
    const { width, height } = submenuRef.current.getBoundingClientRect()
    const { left, right, top } = submenu.rect
    setSubPosition({ left: right + width + 4 <= window.innerWidth ? right : Math.max(4, left - width), top: Math.max(4, Math.min(top - 5, window.innerHeight - height - 4)) })
  }, [submenu])

  useEffect(() => {
    const step = (list, current, direction) => {
      const indexes = list.map((item, index) => (isActionable(item) ? index : -1)).filter((index) => index >= 0)
      if (!indexes.length) return -1
      const position = indexes.indexOf(current)
      if (direction === 'first') return indexes[0]
      if (direction === 'last' || (position === -1 && direction === -1)) return indexes[indexes.length - 1]
      return indexes[(position + direction + indexes.length) % indexes.length]
    }
    const run = (item) => { onClose(); item.onClick?.() }

    const onKeyDown = (event) => {
      const open = submenuState.current
      const list = open ? items[open.index]?.items || [] : items
      const current = open ? subActiveRef.current : activeRef.current
      const select = open ? setSubActive : setActive
      const move = (direction) => select(step(list, current, direction))
      const item = list[current]
      const press = event.key === 'Enter' || event.key === ' '
      let handled = { ArrowDown: () => move(1), ArrowUp: () => move(-1), Home: () => move('first'), End: () => move('last'), Escape: () => (open ? setSubmenu(null) : onClose()) }[event.key]
      if (event.key === 'ArrowLeft' && open) handled = () => setSubmenu(null)
      if ((event.key === 'ArrowRight' || press) && item?.items && isActionable(item)) handled = () => openSubmenu(current, true)
      else if (press && item && isActionable(item)) handled = () => run(item)
      if (handled) { event.preventDefault(); event.stopPropagation(); handled() }
    }
    const onPointerDown = (event) => { if (!ref.current?.contains(event.target)) onClose() }

    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('mousedown', onPointerDown, true)
    window.addEventListener('contextmenu', onPointerDown, true)
    window.addEventListener('blur', onClose)
    window.addEventListener('resize', onClose)
    // La rotella fuori dal menu lo chiude; dentro scorre un elenco più alto della finestra.
    const onWheel = (event) => { if (!ref.current?.contains(event.target)) onClose() }
    window.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('mousedown', onPointerDown, true)
      window.removeEventListener('contextmenu', onPointerDown, true)
      window.removeEventListener('blur', onClose)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('wheel', onWheel)
    }
  }, [items, onClose])

  const panelClass = 'fixed z-50 max-h-[calc(100vh-8px)] min-w-48 max-w-80 select-none overflow-y-auto border border-slate-600 bg-slate-800 py-1 text-sm text-slate-100 shadow-xl'
  const itemClass = (item, highlighted) => `flex w-full items-center justify-between gap-8 px-4 py-1.5 text-left disabled:cursor-default disabled:opacity-40 ${highlighted ? 'bg-slate-600' : ''} ${item.danger ? 'text-rose-400' : ''} ${item.bold ? 'font-semibold' : ''}`
  const separator = (index) => <div key={index} role="separator" className="my-1 border-t border-slate-600" />
  // Non toglie il focus all'editor o al campo di testo su cui si sta agendo.
  const keepFocus = (event) => event.preventDefault()

  return (
    <div ref={ref} onContextMenu={(event) => event.preventDefault()}>
      <div ref={panelRef} role="menu" style={position} className={panelClass}>
        {items.map((item, index) => (item.separator
          ? separator(index)
          : (
            <button
              key={index}
              type="button"
              role="menuitem"
              data-menu-index={index}
              aria-haspopup={item.items ? 'menu' : undefined}
              aria-expanded={item.items ? submenu?.index === index : undefined}
              disabled={item.disabled}
              onMouseDown={keepFocus}
              onMouseEnter={() => {
                if (!isActionable(item)) return
                setActive(index)
                if (item.items) openSubmenu(index)
                else setSubmenu(null)
              }}
              onClick={() => { if (item.items) { openSubmenu(index); return } onClose(); item.onClick?.() }}
              className={itemClass(item, index === active)}
            >
              <span className="truncate">{item.label}</span>
              {item.hint && <span className="shrink-0 text-xs text-slate-400">{item.hint}</span>}
              {item.items && <ChevronRight size={14} className="shrink-0 text-slate-400" />}
            </button>
          )))}
      </div>
      {submenu && items[submenu.index]?.items && (
        <div ref={submenuRef} role="menu" style={subPosition} className={panelClass}>
          {items[submenu.index].items.map((item, index) => (item.separator
            ? separator(index)
            : (
              <button
                key={index}
                type="button"
                role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                aria-checked={item.checked}
                disabled={item.disabled}
                onMouseDown={keepFocus}
                onMouseEnter={() => isActionable(item) && setSubActive(index)}
                onClick={() => { onClose(); item.onClick?.() }}
                className={itemClass(item, index === subActive)}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {item.checked === undefined ? null : <Check size={14} className={`shrink-0 ${item.checked ? '' : 'invisible'}`} />}
                  <span className="truncate">{item.label}</span>
                </span>
              </button>
            )))}
        </div>
      )}
    </div>
  )
}
