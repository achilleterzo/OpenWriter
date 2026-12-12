/**
 * Schermata di un elemento di una pagina del browser interno, per intero anche dove esce dall'area visibile (con `body` si ha tutta la pagina).
 * La pagina si fa scorrere a pezzi e ogni pezzo si cattura (capturePage); i pezzi si cuciono in un'immagine sola, che poi si taglia in parti alte al più
 * TILE_HEIGHT: un'immagine unica di una pagina lunga verrebbe rimpicciolita fino a non leggersi più. Dal secondo pezzo in poi gli elementi fissi o
 * "appiccicosi" (intestazioni, barre) si nascondono, così non si ripetono; alla fine tornano, e la pagina torna dov'era.
 * (Allargare l'area visibile con DevTools, o captureBeyondViewport, nelle schede <webview> ripete la prima schermata: la superficie disegnata resta
 * alta quanto la scheda.)
 */
const TILE_HEIGHT = 1400 // px CSS per immagine: con la larghezza di una pagina resta sotto il lato massimo delle immagini (images.cjs)
const MAX_HEIGHT = 12_600 // px CSS in tutto (9 immagini): oltre, la parte in basso si taglia e il risultato lo dice
const MAX_WIDTH = 4000
const CAPTURE_WORLD = 998
const SETTLE_MS = 80 // dopo i due fotogrammi, un margine per il ridisegno
const SHOT_TIMEOUT_MS = 10_000
const IMAGE_WAIT_MS = 2500 // per pezzo: quanto si aspettano le immagini visibili ancora in caricamento (lazy loading) prima di catturare comunque

function withTimeout(promise, ms) {
  let timer
  return Promise.race([promise, new Promise((_resolve, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { timeout: true })), ms) })]).finally(() => clearTimeout(timer))
}

const FRESH_ATTEMPTS = 25 // una scheda nascosta ridisegna in ritardo: finché la cattura non mostra il segno del pezzo, si riprova
const MARK_SIZE = 2 // px CSS del segno, nell'angolo in alto a sinistra dell'area visibile
const MARK_TOLERANCE = 12
// Colore del segno del pezzo n: diverso da quello del pezzo prima, così una cattura vecchia (o a metà) non passa.
const markColor = (index) => [(40 + index * 53) % 256, (200 + index * 97) % 256, (90 + index * 29) % 256]

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

// Rettangolo dell'elemento in coordinate del documento (px CSS), con l'area visibile e lo scorrimento attuale. Per `html` e `body` vale tutta la pagina.
const rectScript = (selector) => `(() => {
  let element
  try { element = document.querySelector(${JSON.stringify(selector)}) } catch { return { error: 'invalid' } }
  if (!element) return { error: 'missing' }
  const whole = element === document.body || element === document.documentElement
  const box = element.getBoundingClientRect()
  const root = document.documentElement
  const width = whole ? Math.max(root.scrollWidth, document.body ? document.body.scrollWidth : 0, box.width) : box.width
  const height = whole ? Math.max(root.scrollHeight, document.body ? document.body.scrollHeight : 0, box.height) : box.height
  return {
    x: whole ? 0 : box.left + window.scrollX, y: whole ? 0 : box.top + window.scrollY, width, height, tag: element.tagName.toLowerCase(), whole,
    scrollX: window.scrollX, scrollY: window.scrollY, viewportWidth: root.clientWidth || window.innerWidth, viewportHeight: root.clientHeight || window.innerHeight,
    // La cattura comprende le barre di scorrimento: la scala va presa sulla finestra intera.
    windowWidth: window.innerWidth || root.clientWidth,
  }
})()`

// Scorre e dice dove si è arrivati davvero (in fondo alla pagina il browser si ferma prima). Con `mark` ([r, g, b]) mette nell'angolo un segno di quel
// colore: la cattura che lo mostra è di sicuro successiva allo scorrimento (la scheda nascosta può dare un fotogramma vecchio). Senza, toglie il segno.
// Con il segno (cioè prima di catturare) si aspettano anche le immagini che ora sono nell'area visibile e non sono ancora arrivate: con il caricamento
// differito (loading="lazy", o uno script che mette src quando l'immagine entra in vista) partono solo adesso, e senza attesa la cattura mostrerebbe
// riquadri vuoti. Al più IMAGE_WAIT_MS; quelle che non si caricano (errore) non si aspettano. Gli script di caricamento differito (WP Rocket, lazysizes…)
// mettono in src un segnaposto `data:` già "completo" e l'indirizzo vero in un attributo (data-src, data-lazy-src…): finché il segnaposto c'è, l'immagine
// conta come ancora da caricare, e si aspetta il load che segue lo scambio.
const scrollScript = (x, y, mark) => `new Promise((resolve) => {
  // instant: una pagina con scroll-behavior: smooth scorrerebbe a poco a poco, e il fotogramma catturato sarebbe a metà strada.
  window.scrollTo({ left: ${Number(x) || 0}, top: ${Number(y) || 0}, behavior: 'instant' })
  let sign = document.getElementById('__owCaptureMark')
  if (${mark ? 'true' : 'false'}) {
    if (!sign) {
      sign = document.createElement('div')
      sign.id = '__owCaptureMark'
      document.documentElement.appendChild(sign)
    }
    sign.style.cssText = 'all: initial; position: fixed; left: 0; top: 0; width: ${MARK_SIZE}px; height: ${MARK_SIZE}px; z-index: 2147483647; pointer-events: none; background: rgb(${(mark || []).map(Number).join(',')})'
  } else if (sign) sign.remove()
  const done = () => resolve({ x: window.scrollX, y: window.scrollY })
  const frames = () => new Promise((settle) => { requestAnimationFrame(() => requestAnimationFrame(settle)); setTimeout(settle, 500) })
  const LAZY = ['data-src', 'data-lazy-src', 'data-srcset', 'data-lazy-srcset', 'data-original']
  const placeholder = (image) => /^data:/i.test(image.getAttribute('src') || '') && LAZY.some((name) => image.hasAttribute(name))
  const pending = () => Array.from(document.images).filter((image) => {
    if (image.complete && !placeholder(image)) return false
    const box = image.getBoundingClientRect()
    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < window.innerHeight && box.left < window.innerWidth
  })
  frames()
    .then(() => {
      const waiting = ${mark ? 'pending()' : '[]'}
      if (!waiting.length) return null
      const loaded = Promise.all(waiting.map((image) => new Promise((settle) => {
        if (image.complete && !placeholder(image)) { settle(); return }
        image.addEventListener('load', settle, { once: true })
        image.addEventListener('error', settle, { once: true })
      }).then(() => (image.decode ? image.decode().catch(() => {}) : null))))
      return Promise.race([loaded, new Promise((settle) => { setTimeout(settle, ${IMAGE_WAIT_MS}) })]).then(frames)
    })
    .then(done, done)
})`

// Nasconde (o rimette) gli elementi fissi e appiccicosi: si ricordano in questo mondo isolato, che resta lo stesso tra una chiamata e l'altra. Si ripete a
// ogni pezzo, perché alcuni compaiono solo scorrendo (un pulsante "torna su", un indice). Con `selector` (un elemento, non la pagina intera) restano quelli
// dentro l'elemento e quelli che lo contengono: nasconderli toglierebbe parte di ciò che si cattura.
const fixedScript = (selector) => `(() => {
  const hidden = window.__owCaptureHidden || []
  const known = new Set(hidden.map((entry) => entry[0]))
  let target = null
  try { target = ${selector ? `document.querySelector(${JSON.stringify(selector)})` : 'null'} } catch { target = null }
  for (const element of document.querySelectorAll('body *')) {
    if (known.has(element)) continue
    if (target && (target.contains(element) || element.contains(target))) continue
    const position = getComputedStyle(element).position
    if (position !== 'fixed' && position !== 'sticky') continue
    hidden.push([element, element.style.getPropertyValue('visibility'), element.style.getPropertyPriority('visibility')])
    element.style.setProperty('visibility', 'hidden', 'important')
  }
  window.__owCaptureHidden = hidden
  return hidden.length
})()`
const RESTORE_SCRIPT = `(() => {
  for (const [element, value, priority] of window.__owCaptureHidden || []) {
    if (value) element.style.setProperty('visibility', value, priority)
    else element.style.removeProperty('visibility')
  }
  window.__owCaptureHidden = []
})()`

// Le parti da restituire: { tiles: [{ x, y, width, height }], truncated }. Funzione pura (vedi i test).
function planTiles(rect, { tileHeight = TILE_HEIGHT, maxHeight = MAX_HEIGHT, maxWidth = MAX_WIDTH } = {}) {
  const x = Math.max(0, Math.floor(Number(rect.x) || 0))
  const y = Math.max(0, Math.floor(Number(rect.y) || 0))
  const width = Math.min(maxWidth, Math.ceil(Number(rect.width) || 0))
  const fullHeight = Math.ceil(Number(rect.height) || 0)
  if (width < 1 || fullHeight < 1) return { tiles: [], truncated: false }
  const height = Math.min(maxHeight, fullHeight)
  const tiles = []
  for (let top = 0; top < height; top += tileHeight) tiles.push({ x, y: y + top, width, height: Math.min(tileHeight, height - top) })
  return { tiles, truncated: fullHeight > height || Math.ceil(Number(rect.width) || 0) > width }
}

// I pezzi da catturare per coprire [top, bottom) del documento con un'area visibile alta `viewport`: dove scorrere e quali righe del documento tenere.
// Funzione pura (vedi i test). Lo scorrimento reale può fermarsi prima (fine pagina): chi cattura ricalcola le righe su quello.
function planSegments(top, bottom, viewport) {
  const segments = []
  const step = Math.max(1, Math.floor(viewport))
  for (let from = top; from < bottom; from += step) segments.push({ scrollTo: from, from, to: Math.min(bottom, from + step) })
  return segments
}

// Il pixel al centro del segno ha il colore atteso? (bitmap BGRA)
function showsMark(image, [red, green, blue], markPixels) {
  const { width } = image.getSize()
  const bitmap = image.toBitmap()
  const at = Math.floor(markPixels / 2)
  const offset = (at * width + at) * 4
  return Math.abs(bitmap[offset + 2] - red) <= MARK_TOLERANCE && Math.abs(bitmap[offset + 1] - green) <= MARK_TOLERANCE && Math.abs(bitmap[offset] - blue) <= MARK_TOLERANCE
}

// Copre il segno, nella parte ritagliata, con il pixel che gli sta a destra.
function hideMark(bitmap, crop, markPixels) {
  if (crop.x >= markPixels || crop.y >= markPixels || crop.width <= markPixels - crop.x) return bitmap
  for (let row = 0; row < Math.min(crop.height, markPixels - crop.y); row += 1) {
    const line = row * crop.width * 4
    const source = line + (markPixels - crop.x) * 4
    for (let column = 0; column < markPixels - crop.x; column += 1) bitmap.copy(bitmap, line + column * 4, source, source + 4)
  }
  return bitmap
}

const invoke = (contents, code) => contents.executeJavaScriptInIsolatedWorld(CAPTURE_WORLD, [{ code }])

async function captureViewport(contents) {
  try { contents.invalidate() } catch { /* pagina chiusa: lo dirà la cattura */ }
  const image = await withTimeout(contents.capturePage(), SHOT_TIMEOUT_MS).catch((error) => { throw error.timeout ? new Error('The page did not produce an image in time') : error })
  if (image.isEmpty()) throw new Error('The page did not produce an image')
  return image
}

// `prepare(nativeImage)` → { mime, data, width, height } (images.prepareImage); `createFromBitmap(buffer, { width, height })` → nativeImage.
async function captureElement(contents, selector, { prepare, createFromBitmap }) {
  const wanted = String(selector ?? '').trim()
  if (!wanted) throw new Error('Missing CSS selector')
  const rect = await invoke(contents, rectScript(wanted))
  if (rect?.error === 'invalid') throw new Error(`Invalid CSS selector: ${wanted}`)
  if (rect?.error === 'missing') throw new Error(`No element of the page matches the selector ${wanted}`)
  const plan = planTiles(rect || {})
  if (!plan.tiles.length) throw new Error(`The element ${wanted} has no visible size`)
  const area = { x: plan.tiles[0].x, y: plan.tiles[0].y, width: plan.tiles[0].width, height: plan.tiles.reduce((sum, tile) => sum + tile.height, 0) }
  // In larghezza si cattura quello che sta nell'area visibile (la pagina scorre solo in verticale).
  const right = Math.min(area.x + area.width, Math.floor(rect.viewportWidth))
  const left = Math.min(area.x, Math.max(0, right - 1))
  let truncated = plan.truncated || area.x + area.width > right
  const rows = []
  let scale = 0
  let pixelWidth = 0
  let hidFixed = false
  let index = 0
  try {
    for (const segment of planSegments(area.y, area.y + area.height, rect.viewportHeight)) {
      // Senza elementi fissi (si nascondono prima di scorrere, così il fotogramma atteso è già senza): per la pagina intera dal secondo pezzo in poi (in cima
      // l'intestazione è al suo posto), per un elemento da subito (una barra fissa lo coprirebbe).
      if (rows.length || !rect.whole) { hidFixed = true; await invoke(contents, fixedScript(rect.whole ? null : wanted)) }
      const color = markColor(index)
      index += 1
      const at = await invoke(contents, scrollScript(0, segment.scrollTo, color))
      await sleep(SETTLE_MS)
      let shot = await captureViewport(contents)
      scale ||= shot.getSize().width / (rect.windowWidth || rect.viewportWidth)
      const markPixels = Math.max(1, Math.round(MARK_SIZE * scale))
      for (let attempt = 1; attempt < FRESH_ATTEMPTS && !showsMark(shot, color, markPixels); attempt += 1) {
        await sleep(SETTLE_MS)
        shot = await captureViewport(contents)
      }
      const size = shot.getSize()
      // Righe del documento visibili in questo pezzo e non ancora prese (se lo scorrimento si è fermato prima, le prime lo sono già).
      const from = Math.max(segment.from, rows.length ? rows.at(-1).until : area.y, at.y)
      const to = Math.min(segment.to, at.y + rect.viewportHeight)
      if (to > from) {
        const crop = { x: Math.round(left * scale), y: Math.round((from - at.y) * scale), width: pixelWidth || Math.max(1, Math.round((right - left) * scale)), height: Math.max(1, Math.round((to - from) * scale)) }
        crop.width = Math.min(crop.width, size.width - crop.x)
        crop.height = Math.min(crop.height, size.height - crop.y)
        pixelWidth ||= crop.width
        if (crop.width === pixelWidth) rows.push({ bitmap: hideMark(shot.crop(crop).toBitmap(), crop, markPixels), height: crop.height, until: to })
      }
    }
  } finally {
    if (hidFixed) await invoke(contents, RESTORE_SCRIPT).catch(() => {})
    await invoke(contents, scrollScript(rect.scrollX, rect.scrollY, null)).catch(() => {})
  }
  if (!rows.length) throw new Error(`The element ${wanted} could not be captured`)
  if (rows.at(-1).until < area.y + area.height) truncated = true
  // Le righe dei pezzi, una sotto l'altra (bitmap BGRA: una riga dopo l'altra, tutte della stessa larghezza).
  const height = rows.reduce((sum, row) => sum + row.height, 0)
  const stitched = createFromBitmap(Buffer.concat(rows.map((row) => row.bitmap)), { width: pixelWidth, height })
  const images = []
  const tilePixels = Math.max(1, Math.round(TILE_HEIGHT * scale))
  for (let top = 0; top < height; top += tilePixels) images.push(prepare(stitched.crop({ x: 0, y: top, width: pixelWidth, height: Math.min(tilePixels, height - top) })))
  return { images, tag: rect.tag, width: Math.ceil(rect.width), height: Math.ceil(rect.height), truncated }
}

module.exports = { captureElement, planTiles, planSegments, withTimeout, TILE_HEIGHT, MAX_HEIGHT }
