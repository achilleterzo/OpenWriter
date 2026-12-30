import { t } from '../i18n/index.js'

export { lineDiff } from './diffLines.js'

// Raggruppa le righe invariate lunghe in un unico segnaposto, mantenendo `context` righe attorno alle modifiche.
export function collapseDiff(lines, context = 3) {
  const keep = new Array(lines.length).fill(false)
  lines.forEach((line, index) => {
    if (line.type === 'same') return
    for (let k = Math.max(0, index - context); k <= Math.min(lines.length - 1, index + context); k += 1) keep[k] = true
  })
  const result = []
  let hidden = 0
  lines.forEach((line, index) => {
    if (keep[index]) {
      if (hidden) { result.push({ type: 'gap', text: t('{hidden} unchanged lines', { hidden }) }); hidden = 0 }
      result.push(line)
    } else hidden += 1
  })
  if (hidden) result.push({ type: 'gap', text: t('{hidden} unchanged lines', { hidden }) })
  return result
}
