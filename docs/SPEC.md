# OpenWriter: specifica

Un programma per computer per scrivere documenti in formato Markdown, cioè testo semplice con pochi segni per titoli e grassetti. Ha un assistente di intelligenza artificiale e tiene i file sul computer di chi scrive.

Descrive il software com'è oggi. Quello che deve cambiare è in una sezione a parte.

Ogni requisito ha un numero, per citarlo nei task e nelle revisioni.

## Scopo

- Permette di scrivere e di tenere insieme bozze, fonti e decisioni di un lavoro, in file che restano sul proprio computer e si aprono anche con altri programmi.
  - Visto in: `README.md:11`, `docs/adr/0003-markdown-documents-belong-to-the-user.md:11`

## Chi lo usa

- Chi scrive articoli, libri o documenti di progetto, e vuole l'aiuto di un assistente controllando ogni modifica.
  - Visto in: `README.md:11`, `README.md:73`
- Programmi assistenti esterni, come Claude Code o Codex, che si collegano per leggere, cercare e proporre modifiche.
  - Visto in: `README.md:60`

## Cosa fa

- **REQ-001** Si scrive in modo visuale o direttamente nel testo sorgente. Si aprono anche file Word e PDF, che vengono importati, e si esporta in Word, PDF o Markdown.
  - Si verifica così: Aprire un file Word, salvarlo ed esportarlo in PDF.
  - Visto in: `docs/guide/documents-and-editor.md:7`, `docs/guide/documents-and-editor.md:18`
- **REQ-002** Di ogni documento si conservano le versioni precedenti. Si possono confrontare, ripristinare o cancellare.
  - Si verifica così: Salvare due volte un documento e ripristinare la prima versione.
  - Visto in: `docs/README.md:90`, `electron/project-file.cjs:367`
- **REQ-003** Se un altro programma cambia un documento aperto con modifiche non salvate, le due versioni vengono unite paragrafo per paragrafo. Le novità restano da accettare o rifiutare.
  - Si verifica così: Modificare lo stesso file con un altro programma mentre è aperto.
  - Visto in: `docs/guide/documents-and-editor.md:33`, `src/App.jsx:896`
- **REQ-004** Alla riapertura tornano le schede aperte e le bozze non salvate di ogni progetto.
  - Si verifica così: Scrivere senza salvare, chiudere e riaprire il programma.
  - Visto in: `src/App.jsx:310`, `electron/main.cjs:552`
- **REQ-005** Un assistente rilegge, riscrive e riassume, con diversi servizi di intelligenza artificiale, anche uno che gira sul proprio computer.
  - Si verifica così: Chiedere una correzione e controllare le proposte.
  - Visto in: `README.md:73`
- **REQ-006** Si cerca per parole o per significato, in un progetto o in più progetti che accettano di condividere.
  - Si verifica così: Cercare un concetto con parole diverse da quelle del testo.
  - Visto in: `README.md:75`

## Regole

- **REQ-007** Il testo scritto dalla persona va conservato esattamente com'è. Il programma non deve risistemare ciò che non gli è stato chiesto.
  - Si verifica così: Aprire e salvare un documento con tabelle, note e formule: il file non deve cambiare.
  - Visto in: `docs/adr/0003-markdown-documents-belong-to-the-user.md:12`
- **REQ-008** Le modifiche degli assistenti sono proposte da accettare o rifiutare. L'approvazione automatica vale solo se la persona la accende.
  - Si verifica così: Far modificare un testo all'assistente e rifiutare la modifica.
  - Visto in: `docs/adr/0004-the-user-decides.md:11`
- **REQ-009** Se il file sul disco è cambiato dall'ultima lettura, il salvataggio si ferma e non sovrascrive.
  - Si verifica così: Cambiare il file da fuori e poi salvare.
  - Visto in: `electron/main.cjs:2863`, `electron/document-write.cjs:44`
- **REQ-010** Prima di sovrascrivere un file cambiato da fuori se ne conserva sempre una copia.
  - Si verifica così: Spegnere le versioni automatiche, cambiare il file da fuori, salvare e ritrovare il testo cambiato da fuori.
- **REQ-011** Se la copia di un file cambiato da fuori non riesce, il file non viene sovrascritto e la persona viene avvisata. Vale anche per un file già esistente scelto con «salva con nome» e per i file aperti nel lettore di testo.
  - Si verifica così: In una prova, far fallire la copia: il file cambiato da fuori resta uguale e compare un avviso.
- **REQ-012** Si tengono al massimo 100 versioni per documento. Si scartano per prime le più vecchie create in automatico.
  - Si verifica così: Superare 100 versioni e guardare quali restano.
  - Visto in: `electron/project-file.cjs:33`, `electron/project-file.cjs:379`
- **REQ-013** Il lettore dei file di testo non apre file oltre 1 MB, file binari o con una codifica diversa da UTF-8.
  - Si verifica così: Provare ad aprire un file di testo di 2 MB.
  - Visto in: `electron/text-file.cjs:17`, `docs/guide/documents-and-editor.md:22`
- **REQ-014** Un documento si modifica in una sola finestra alla volta. Nelle altre è in sola lettura.
  - Si verifica così: Aprire lo stesso documento in due finestre.
  - Visto in: `docs/guide/documents-and-editor.md:40`

## Dati e privacy

- **REQ-015** Ogni progetto ha una cartella nascosta chiamata .ow. Contiene impostazioni, note, versioni, conversazioni, memoria e cronologia di navigazione, e può contenere testi personali.
  - Si verifica così: Aprire un progetto e guardare la cartella .ow.
  - Visto in: `docs/README.md:63`, `docs/README.md:88`
- **REQ-016** OpenWriter stores unsaved drafts for all projects in a single file, `sessions.json`, in the application data directory.
  - Verification: Leave a draft open and locate `sessions.json`.
  - See `electron/main.cjs` and `electron/sessions-store.cjs`.
- **REQ-017** Il testo va al servizio di intelligenza artificiale scelto solo quando si invia una richiesta. Con un modello locale resta sul computer, salvo che il suo indirizzo punti altrove.
  - Si verifica così: Leggere la guida sulla riservatezza e controllare le impostazioni.
  - Visto in: `docs/guide/privacy.md:7`

## Qualità e sicurezza

- **REQ-018** OpenWriter creates a new temporary file in the same directory as the document and flushes its entire contents to disk before renaming it to replace the document. If the rename remains blocked, OpenWriter preserves the original and reports the location of the new copy in the error message. A power outage may leave the previous version in place because OpenWriter does not flush the directory.
  - Verification: Run `node --test tests/atomic-write.test.cjs` to check the order of operations, the protection of existing files and recovery when the destination remains locked.
  - See [Atomic file writes](reference/electron/atomic-write.cjs.md).
- **REQ-019** OpenWriter preserves a damaged sessions file in the same directory as `sessions.damaged-<timestamp>.json` and warns the user. It retains the original bytes for invalid UTF-8, malformed JSON and invalid session structures. If reading or preserving the file fails, OpenWriter leaves the original intact.
  - Verification: Damage a test file, restart the application and save a new session. Reveal the copy through the warning and compare it byte for byte with the damaged file.
  - See `electron/sessions-store.cjs`, `electron/sessions-warning.cjs` and `tests/sessions-store.test.cjs`.
- **REQ-020** La copia del file cambiato da fuori si fa sempre, anche con le versioni automatiche spente. Vale anche per un file già esistente scelto con «salva con nome» e per i file aperti nel lettore di testo.
  - Si verifica così: Spegnere le versioni automatiche, cambiare un file da fuori e ritrovare il testo nella cronologia già prima di accettare o rifiutare le modifiche. Ripetere con la cronologia piena e controllare che il testo resti disponibile dopo il salvataggio.
  - Visto in: `electron/main.cjs:2869`, `electron/document-write.cjs:27`, `docs/guide/documents-and-editor.md:35`
- **REQ-021** Note, segnalibri, memoria e impostazioni di progetto, se rovinati, fermano l'operazione con un messaggio invece di essere riscritti.
  - Si verifica così: Rovinare il file di una nota di prova e aprire il documento.
  - Visto in: `electron/notes-store.cjs:55`, `electron/project-file.cjs:96`
- **REQ-022** Automated tests cover external changes, document writes, session recovery, the 100-version limit, history moves and deletion, and protection against damaged history, note and bookmark files.
  - Verification: Run `node --test tests/project-annotations-history.test.cjs tests/document-write.test.cjs tests/external-changes.test.cjs tests/sessions-store.test.cjs tests/sessions-warning.test.cjs`.
  - See `tests/project-annotations-history.test.cjs`, `tests/document-write.test.cjs`, `tests/external-changes.test.cjs`, `tests/sessions-store.test.cjs` and `tests/sessions-warning.test.cjs`.
- **REQ-023** Il programma è disponibile in sei lingue: inglese, italiano, francese, spagnolo, tedesco e portoghese.
  - Si verifica così: Cambiare lingua nelle impostazioni.
  - Visto in: `README.md:85`

## Tecnologie

- JavaScript con Electron (programma desktop), React (interfaccia), Vite (preparazione del codice), Tailwind CSS (grafica) e Tiptap 3 (editor di testo). ESM in src/, CommonJS in electron/.
  - Visto in: `package.json:22`, `CONTRIBUTING.md:62`
- SQLite FTS5 (ricerca nel testo), ONNX Runtime (ricerca per significato sul computer) e MCP SDK (collegamento con assistenti e servizi). Versione del programma: 1.22.0.
  - Visto in: `package.json:4`, `package.json:24`, `docs/README.md:189`
- Controlli con node --test (prove), ESLint (errori nel codice) e TypeScript sui commenti JSDoc, solo per quattro file. Electron, Vite e React sono richiesti come "latest", cioè senza una versione dichiarata.
  - Visto in: `package.json:13`, `package.json:59`, `docs/README.md:166`

## Architettura

- Due parti: il processo principale in electron/ tocca file, chiavi e rete; il renderer in src/ è l'interfaccia. Comunicano solo tramite canali IPC dichiarati in preload.cjs, controllati da una prova.
  - Visto in: `CONTRIBUTING.md:54`, `docs/README.md:167`
- La regola è un modulo piccolo per ogni compito, con scritture tramite il suo archivio. main.cjs, App.jsx e AiChatPanel.jsx restano però molto grandi e cambiano spesso.
  - Visto in: `CONTRIBUTING.md:55`, `history.txt:159`
- Non tutte le scritture usano la scrittura atomica (file provvisorio e rinomina): per esempio le impostazioni dell'intelligenza artificiale e le chiavi cifrate.
  - Visto in: `electron/ai-providers.cjs:514`, `electron/ai-providers.cjs:558`

## Come si registrano le decisioni

- Le scelte difficili da cambiare sono scritte in docs/adr/ come ADR (brevi schede di decisione), numerate. Ognuna ha stato, contesto, decisione e conseguenze; una scelta nuova sostituisce la vecchia senza riscriverla.
  - Visto in: `docs/adr/README.md:22`, `docs/adr/README.md:26`

## Vincoli

- **REQ-024** Deve funzionare su Windows, macOS e Linux. La pubblicazione avviene con GitHub Actions, che esegue i controlli solo quando si prepara una versione.
  - Si verifica così: Guardare quando parte il flusso di pubblicazione.
  - Visto in: `.github/workflows/build-desktop.yml:3`, `.github/workflows/build-desktop.yml:147`

## Cosa deve cambiare

- Fare una revisione della stabilità e della solidità dei documenti.
- La revisione riguarda i documenti degli utenti: non devono perdersi, rovinarsi o cambiare da soli.

## Piano

- La revisione elenca i problemi e corregge subito quelli che possono far perdere testo.
- Fase 1: provare i casi in cui un documento può perdersi, rovinarsi o cambiare da solo. Alla fine si ha un elenco dei problemi, ciascuno con una prova e segnato come grave se può far perdere testo.
- Fase 2: correggere i problemi gravi: copia dei file cambiati da fuori sempre fatta, stop con avviso se non riesce, bozze protette e scrittura più sicura. Si prova senza perdere testo, e viene subito perché qui si rischia il lavoro delle persone.
- Fase 3: aggiungere prove sulla fedeltà del testo e sulla cronologia, ed eseguirle a ogni proposta di modifica. Si vede subito quando un cambiamento rompe un documento.

## Schede di architettura

Come si costruisce bene questo tipo di software. Dove le schede e questa specifica dicono cose diverse, vale la specifica.

- [Desktop application](architecture/desktop-app.md)
- [Documents that stay true](architecture/living-docs.md)
- [Check what comes from outside](architecture/trust-boundaries.md)
