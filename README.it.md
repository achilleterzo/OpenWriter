# OpenWriter

**Write. Connect. Create.**

**Italiano** · [English](README.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Português](README.pt.md)

[![Collaboratore di XERJ Corpus Hub](https://hub.xerj.org/contributors/achilleterzo/badge.svg)](https://hub.xerj.org/contributors/achilleterzo)

**Uno spazio di lavoro locale, fatto di documenti, per la creazione assistita dall'IA.**

Scrivi una storia, tieni un blog, ridisegna un sito o progetta un prodotto fisico. OpenWriter tiene insieme le ricerche, le bozze e le decisioni in semplice Markdown, sul tuo computer. Collega un assistente IA e gli strumenti che già usi per trasformare quei documenti in lavori pubblicati, layout modificabili o prototipi funzionanti.

[Scarica OpenWriter](https://github.com/achilleterzo/OpenWriter/releases) · [Esegui dai sorgenti](#per-iniziare) · [Documentazione](#documentazione)

## Scrivi

Un progetto comincia spesso con poche righe su ciò che hai in mente. Mentre lavori, quelle righe diventano una raccolta di fonti, bozze, specifiche e decisioni. OpenWriter ti lascia modificarle visivamente o lavorare direttamente in Markdown.

Tieni il ragionamento accanto al risultato. Se elimini un capitolo, cambi un layout o rivedi una specifica, una breve nota che spiega perché ti risparmia dal tornare sulla stessa domanda mesi dopo. Puoi riprendere il lavoro in un'altra sessione, con un altro modello o in qualsiasi editor che legga Markdown.

## Collega

Trova un passaggio dalle parole o dal significato. Sei tu a decidere quali progetti condividono la loro conoscenza, così un articolo può attingere a un archivio di ricerca e un seguito può rifarsi a un volume precedente.

Dai un ruolo all'assistente attraverso le istruzioni del progetto. Per un progetto editoriale, potresti scrivere questo nel tuo file di contesto.

> Fai l'editor. Verifica le affermazioni di fatto rispetto alle fonti di questo progetto. Segnala tutto ciò che non puoi verificare. Lascia intatte le citazioni dirette e proponi tagli dove mi ripeto.

Puoi anche collegare applicazioni tramite il Model Context Protocol (MCP). Gli strumenti e i permessi che un collegamento fornisce determinano che cosa l'assistente può fare fuori da OpenWriter.

## Crea

### Tieni un blog, dalla ricerca alla pubblicazione

Tieni un calendario editoriale, una guida di stile e una cartella di fonti accanto alle bozze. Salva le pagine web per la ricerca offline, poi chiedi all'assistente di controllare un nuovo articolo rispetto alle tue note e di trovare i post correlati da collegare.

Con un collegamento MCP compatibile con la tua piattaforma di pubblicazione, puoi mandare l'articolo al CMS come bozza, rivedere l'anteprima e pubblicarlo direttamente da OpenWriter. La prossima volta che torni sull'argomento, le fonti e le decisioni editoriali sono ancora nel progetto.

### Trasforma un portfolio in un brief di progetto e in layout modificabili

In un restyling di portfolio a cui abbiamo lavorato, l'artista vendeva dipinti su richiesta di preventivo. Abbiamo chiesto all'assistente di esplorare il sito esistente, leggere la biografia dell'artista e documentare come i visitatori scoprivano un'opera e ne chiedevano un preventivo. Gli strumenti del browser possono catturare un'intera pagina o un singolo elemento come riferimento visivo.

Abbiamo tenuto i risultati in un file Markdown e la direzione del progetto in un altro. Con OpenPencil collegato tramite MCP, l'assistente ha prodotto layout modificabili per desktop e mobile, compresi un catalogo e una pagina dell'opera. Se mostrare i prezzi è rimasta una questione aperta per l'artista.

Un primo layout ripeteva l'anno e le dimensioni di ogni dipinto in tre punti. Li abbiamo tenuti in un'unica tabella e registrato il motivo nelle note di progetto. Chi costruirà il sito può ora vedere perché quella tabella è lì.

### Coordina un dispositivo, la sua interfaccia e il suo firmware

Immagina di progettare un dispositivo ESP32 con touchscreen. La specifica del display dà al designer una dimensione della tela, all'ingegnere elettronico un connettore e un'assegnazione dei pin da verificare, e allo sviluppatore del firmware una risoluzione e un formato colore da supportare.

Con le integrazioni adatte, potresti usare OpenPencil per l'interfaccia, uno strumento di progettazione PCB per l'elettronica e un agente di programmazione per l'implementazione in LVGL. Se il display passa da 320 × 240 a 480 × 320, chiedi all'assistente di tracciare l'impatto sui documenti e di preparare una lista di controllo per ogni disciplina.

## Come lavorano insieme gli agenti

OpenWriter può fare sia da client sia da server MCP.


| Collegamento                                             | Che cosa ti permette di fare                                                                                                                                         |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenWriter si collega a un server MCP esterno            | Dà all'assistente integrato gli strumenti di un'altra applicazione, come OpenPencil, per lavorare su un progetto grafico.                                            |
| Un agente esterno si collega al server MCP di OpenWriter | Permette a Claude Code, Codex, OpenCode o a un client IDE di cercare nella conoscenza del progetto, modificare documenti e affidare lavoro all'assistente integrato. |


Per collegare un agente esterno, copia la configurazione da **Impostazioni → Agenti (MCP)** nel client.

Per esempio, mentre un agente di programmazione implementa una funzionalità, può chiamare `ask_agent` per far scrivere a OpenWriter in parallelo la guida corrispondente. La richiesta apre una chat attribuita all'agente chiamante e usa le istruzioni, le skill e la memoria del progetto. Chi ha chiamato può ritrovare quella conversazione con `list_chats` e controllarne gli ultimi messaggi con `read_chat`.

Entrambi gli agenti possono usare `search_knowledge` per recuperare i passaggi pertinenti, compreso il materiale degli altri progetti che scegli di condividere. Una guida può attingere alla documentazione del progetto di origine anche quando quel progetto è chiuso. Puoi rivedere le modifiche nell'editor e accettarle o rifiutarle.

## Cosa fa

**Scrivi.** Editing di testo ricco con il Markdown come formato nativo, vista sorgente, trova e sostituisci, note e segnalibri, cronologia dei documenti, importazione di DOCX e PDF, esportazione in DOCX, PDF o in un file Markdown autonomo, e un lettore di testo per qualsiasi altro file di testo. → [Documenti ed editor](docs/guide/documents-and-editor.md)

**Delega e rivedi.** Un assistente che corregge, riscrive, riassume e modifica, con azioni rapide, skill di scrittura, memoria di progetto e diversi provider di IA (Ollama, Ollama Cloud, OpenRouter, Codex, Claude, Gemini). I messaggi scritti mentre lavora aspettano in coda o entrano nel lavoro in corso. Le azioni rapide si modificano, e un progetto può avere le sue, importate in blocco da un altro progetto. Ogni modifica viene applicata sul posto e segnata perché tu la accetti o la rifiuti. Puoi anche abilitare l'accettazione e il salvataggio automatici per progetto. La temperatura della scrittura e quanto l'assistente può fare si impostano per progetto, e un turno interrotto può riprendere dall'ultimo passo. → [L'assistente](docs/guide/assistant.md)

**Trova.** Ricerca per parole e per significato, in un progetto o in tutti, con un modello che gira sul tuo computer e viene scaricato solo se lo chiedi. Un interruttore per le parole intere la rende una ricerca esatta, quando cerchi un nome, un'espressione o una citazione così come sono. Se il computer ha più di una scheda grafica, scegli quale usa la ricerca per significato. Le pagine web si possono salvare in un progetto e cercare offline. → [Conoscenza](docs/guide/knowledge.md)

**Vedi tutto insieme.** La Home dei progetti è una rete di tutti i tuoi progetti, collegati quando i loro contenuti sono vicini nel significato, con una ricerca che funziona come quella di un agente e bolle che si accendono nei colori del semaforo in base alla pertinenza. → [Home dei progetti](docs/guide/projects-home.md)

**Organizza.** Progetti con esplora file, sotto-progetti, documenti collegati e un'icona propria. Gli spazi di lavoro filtrano i progetti che vedono tu, l'assistente e gli agenti. → [Progetti](docs/guide/projects.md) · [Spazi di lavoro](docs/guide/workspaces.md)

**Condividi la conoscenza in modo selettivo.** Scegli quali progetti indicizzare e quali possono condividere passaggi con altri progetti. → [Agenti esterni (MCP)](docs/guide/external-agents.md)

**Integra.** Associazioni dei file e voce della cartella nel file manager, un browser integrato con vista di lettura, più finestre su progetti diversi, aggiornamenti quando vuoi tu. → [L'applicazione e il sistema](docs/guide/system.md)

L'interfaccia è disponibile in inglese, italiano, francese, spagnolo, tedesco e portoghese, con temi, colori d'accento e tipografia che puoi cambiare.

## Privacy

Puoi scrivere, organizzare progetti, prendere note e cercare per parole chiave senza un account e senza un provider di IA. La ricerca per significato gira in locale sulla CPU o su una GPU che scegli tu. Il pacchetto del modello si scarica su richiesta, e l'indice e i vettori restano sul tuo computer.

Scegli un modello Ollama locale per l'inferenza in locale. Quando usi un modello remoto, un agente esterno o uno strumento collegato, il contenuto incluso nelle sue richieste può uscire dal tuo computer. Considera che cosa contiene uno screenshot o un estratto di documento prima di condividerlo.

Il server MCP integrato è facoltativo, ascolta su `127.0.0.1` e richiede un token. Vedi la [guida alla privacy](docs/guide/privacy.md) per i dettagli.

## Per iniziare

Realizzato con Electron, React, Vite, Tailwind CSS e Tiptap.

OpenWriter gira su Windows (installer), macOS (DMG) e Linux (AppImage, DEB). Le build pronte sono nella [pagina delle release](https://github.com/achilleterzo/OpenWriter/releases); compilarlo da soli richiede i passi qui sotto.

Requisiti: Node.js 22 o successivo e npm. Esegui i comandi qui sotto nella cartella in cui hai clonato il repository, comunque tu l'abbia chiamata:

```bash
npm install
npm run dev
```

Il comando di sviluppo avvia Vite e apre l'applicazione Electron. Le modifiche in `src/` si ricaricano da sole. Le modifiche in `electron/` richiedono di riavviare il comando di sviluppo. Le associazioni dei file e la voce della cartella non vengono registrate nella versione di sviluppo. Installa una build per provarle.

I test unitari si eseguono con `npm run test:unit`. Il comando `npm test` esegue anche la build di produzione. Alcuni test semantici girano sul modello vero e vengono saltati se `OW_SEMANTIC_PACK` non punta a una cartella di pacchetto installata.

Per creare ed eseguire in locale una build di produzione:

```bash
npm run build
npm start
```

## Documentazione

- [Documentazione tecnica](docs/README.md): l'architettura, la memorizzazione dei progetti, gli strumenti dell'assistente, il flusso di sviluppo e il processo di rilascio, con una pagina di riferimento per ogni file sorgente.
- Le guide delle funzioni, una pagina per area: [documenti ed editor](docs/guide/documents-and-editor.md), [l'assistente](docs/guide/assistant.md), [agenti esterni (MCP)](docs/guide/external-agents.md), [progetti](docs/guide/projects.md), [Home dei progetti](docs/guide/projects-home.md), [spazi di lavoro](docs/guide/workspaces.md), [conoscenza](docs/guide/knowledge.md), [l'applicazione e il sistema](docs/guide/system.md), [privacy](docs/guide/privacy.md).
- [Note di progetto](docs/design/workspaces.md): le decisioni prese prima di costruire.

Tutta la documentazione del progetto in `docs/` è stata prodotta con OpenWriter stesso, usando il suo editor e il suo assistente IA.

## Compilare e pubblicare

```bash
npm run dist:desktop  # Windows
npm run dist:mac      # macOS
npm run dist:linux    # Linux
```

Spingere un tag `v*`, o avviare a mano il workflow `Build Desktop App`, esegue lint e test, compila i pacchetti per Windows, Linux e macOS e li pubblica come asset della release GitHub. I passi sono nella [documentazione tecnica](docs/README.md#releases).

## Contribuire

Issue e pull request sono benvenute. Vedi [CONTRIBUTING.md](CONTRIBUTING.md) per la struttura del progetto, le convenzioni di codice, i requisiti della documentazione e le indicazioni per segnalare un bug.

Prima di aprire una pull request, esegui:

```bash
npm run lint
npm test
```

Mantieni le modifiche circoscritte e includi una descrizione chiara del comportamento visibile all'utente che esse cambiano.

## Licenza

OpenWriter è rilasciato con licenza MIT. Vedi [LICENSE](LICENSE) per i termini completi.

## Sostieni

Se trovi utile questo progetto e vuoi sostenerne lo sviluppo:

[![Offrimi un caffè](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/achilleterb)

