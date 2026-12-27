/**
 * La comparsa delle sinapsi nella rete dei progetti (ProjectGraph.jsx): i collegamenti arrivano tutti insieme, dopo le bolle, e invece di accendersi di colpo
 * crescono uno dopo l'altro, nell'ordine in cui sono dati (i più forti per primi). Quelli già comparsi restano; uno sparito e tornato ricompare.
 */
const DURATION = 900 // quanto impiega una sinapsi a raggiungere l'altra bolla
const STEP = 140 // distanza tra la partenza di una e della successiva
const SPREAD = 2400 // con molte sinapsi le partenze si stringono: tutte entro questo tempo

export function createEdgeReveal() {
  const starts = new Map() // chiave → istante di partenza
  let next = 0

  return {
    // `keys`: le sinapsi presenti adesso; `now` in millisecondi. → quanto è cresciuta ognuna (0-1), nello stesso ordine.
    progress(keys, now) {
      const present = new Set(keys)
      for (const key of starts.keys()) if (!present.has(key)) starts.delete(key)
      const arrivals = keys.filter((key) => !starts.has(key))
      if (arrivals.length) {
        const step = Math.min(STEP, SPREAD / arrivals.length)
        let at = Math.max(now, next)
        for (const key of arrivals) { starts.set(key, at); at += step }
        next = at
      }
      return keys.map((key) => {
        const t = Math.min(1, Math.max(0, (now - starts.get(key)) / DURATION))
        return t * t * (3 - 2 * t)
      })
    },
    reset() { starts.clear(); next = 0 },
  }
}
