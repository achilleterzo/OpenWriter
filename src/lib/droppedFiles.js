/**
 * Un trascinamento elenca gli stessi file due volte, in `files` e in `items`; una cartella può comparire solo in `items`. Si parte da `files` e si aggiunge
 * solo ciò che lì manca, per nome: confrontare anche data e dimensione non basta, perché un'immagine trascinata da un altro programma esiste solo come dati e
 * le due copie possono avere date diverse (finivano salvate entrambe, la seconda come "nome (1)").
 */
export function droppedFiles(dataTransfer) {
  const files = Array.from(dataTransfer.files || [])
  const names = new Set(files.map((file) => file.name))
  const others = Array.from(dataTransfer.items || []).filter((item) => item.kind === 'file').map((item) => item.getAsFile()).filter((file) => file && !names.has(file.name))
  return [...files, ...others]
}
