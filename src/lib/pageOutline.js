/**
 * Lo schema di una pagina web: le sue parti (intestazione, navigazione, sezioni, articoli, tabelle, figure, piè di pagina…) e i titoli, ognuna con un
 * selettore CSS che la individua da sola. Serve a chi deve catturare una parte precisa con screenshot_browser / browser_screenshot (selector) senza
 * conoscere il codice della pagina: prima legge lo schema (browser_read con outline), poi passa il selettore della parte che vuole.
 *
 * `pageOutline` si esegue DENTRO la pagina (OUTLINE_SCRIPT ne è il testo): non deve usare nulla di esterno.
 */
export function pageOutline() {
  const LIMIT = 120
  const CONTAINERS = 'header, nav, main, section, article, aside, footer, form, table, figure, dialog, [role="banner"], [role="navigation"], [role="main"], [role="region"], [role="complementary"], [role="contentinfo"], [role="search"]'
  const HEADINGS = 'h1, h2, h3, h4, h5, h6'
  const clean = (value, max) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max)
  const shown = (element) => {
    const box = element.getBoundingClientRect()
    if (box.width < 2 || box.height < 2) return null
    const style = getComputedStyle(element)
    if (style.display === 'none' || style.visibility === 'hidden') return null
    return box
  }
  const unique = (selector, element) => {
    try {
      const found = document.querySelectorAll(selector)
      return found.length === 1 && found[0] === element
    } catch {
      return false
    }
  }
  const byId = (element) => (element.id ? `#${CSS.escape(element.id)}` : '')
  // Un passo del percorso: il tag, la prima classe leggibile (per chi legge) e la posizione tra i fratelli dello stesso tag (perché sia univoco).
  const step = (element) => {
    const tag = element.tagName.toLowerCase()
    const name = [...element.classList].find((item) => /^[A-Za-z_-][\w-]*$/.test(item))
    const same = element.parentElement ? [...element.parentElement.children].filter((child) => child.tagName === element.tagName) : []
    return `${tag}${name ? `.${CSS.escape(name)}` : ''}${same.length > 1 ? `:nth-of-type(${same.indexOf(element) + 1})` : ''}`
  }
  // Il selettore più corto che trova l'elemento e solo lui: un id univoco, altrimenti il percorso dal basso, fermandosi appena basta.
  const selectorOf = (element) => {
    if (byId(element) && unique(byId(element), element)) return byId(element)
    const parts = []
    for (let current = element; current && current !== document.documentElement; current = current.parentElement) {
      if (current !== element && byId(current) && unique(byId(current), current)) {
        parts.unshift(byId(current))
        return parts.join(' > ')
      }
      parts.unshift(current === document.body ? 'body' : step(current))
      if (unique(parts.join(' > '), element)) return parts.join(' > ')
      if (current === document.body) break
    }
    return parts.join(' > ')
  }
  const headingOf = (element) => element.querySelector(HEADINGS)
  const labelOf = (element) => {
    const labelled = element.getAttribute('aria-labelledby')
    const named = element.getAttribute('aria-label') || (labelled ? labelled.split(/\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' ') : '')
    if (clean(named, 80)) return clean(named, 80)
    if (element.matches(HEADINGS)) return clean(element.innerText, 80)
    if (element.tagName === 'TABLE' && element.caption) return clean(element.caption.innerText, 80)
    if (element.tagName === 'FIGURE') {
      const caption = element.querySelector('figcaption')
      if (caption) return clean(caption.innerText, 80)
    }
    const heading = headingOf(element)
    return heading ? clean(heading.innerText, 80) : ''
  }

  const listed = new Map()
  const items = []
  let more = 0
  for (const element of document.body ? document.body.querySelectorAll(`${CONTAINERS}, h1, h2, h3`) : []) {
    const box = shown(element)
    if (!box) continue
    let parent = element.parentElement
    while (parent && !listed.has(parent)) parent = parent.parentElement
    // Un titolo che fa già da etichetta della sua parte non si ripete.
    if (element.matches(HEADINGS) && parent && headingOf(parent) === element) continue
    if (items.length >= LIMIT) { more += 1; continue }
    const depth = parent ? listed.get(parent) + 1 : 0
    listed.set(element, depth)
    items.push({ depth, tag: element.tagName.toLowerCase(), label: labelOf(element), width: Math.round(box.width), height: Math.round(box.height), selector: selectorOf(element) })
  }
  return { title: document.title, url: location.href, items, more }
}

export const OUTLINE_SCRIPT = `(${pageOutline.toString()})()`

// Il testo per il modello: una riga per parte, rientrata secondo l'annidamento, con il selettore da passare alla schermata.
export function formatOutline(target, outline, warning) {
  const items = Array.isArray(outline?.items) ? outline.items : []
  const lines = items.map((item) => `${'  '.repeat(Math.max(0, Math.min(8, Number(item.depth) || 0)))}- ${item.tag}${item.label ? ` “${item.label}”` : ''} (${item.width}x${item.height}) — ${item.selector}`)
  const more = outline?.more ? `\n[…and ${outline.more} more parts not listed]` : ''
  const body = lines.length ? lines.join('\n') : '(no sections or headings found: use "body" for the whole page)'
  return `${warning}\n[Tab ${target.number} (${target.shortId})] ${outline?.title || ''} — ${outline?.url || ''}\nPage outline: each part with its CSS selector, to pass as selector to the screenshot tool ("body" is the whole page).\n---\n${body}${more}`
}
