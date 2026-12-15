# OpenWriter

**Write. Connect. Create.**

**Deutsch** · [English](README.md) · [Italiano](README.it.md) · [Español](README.es.md) · [Français](README.fr.md) · [Português](README.pt.md)

[![Mitwirkender am XERJ Corpus Hub](https://hub.xerj.org/contributors/achilleterzo/badge.svg)](https://hub.xerj.org/contributors/achilleterzo)

**Ein lokaler, dokumentbasierter Arbeitsbereich für KI-gestütztes Erschaffen.**

Schreiben Sie eine Geschichte, führen Sie einen Blog, gestalten Sie eine Website neu oder planen Sie ein physisches Produkt. OpenWriter hält Recherchen, Entwürfe und Entscheidungen in einfachem Markdown auf Ihrem Rechner zusammen. Verbinden Sie einen KI-Assistenten und die Werkzeuge, die Sie ohnehin nutzen, um diese Dokumente in veröffentlichte Arbeiten, bearbeitbare Layouts oder funktionierende Prototypen zu verwandeln.

[OpenWriter herunterladen](https://github.com/achilleterzo/OpenWriter/releases) · [Aus dem Quellcode starten](#erste-schritte) · [Dokumentation](#dokumentation)

## Schreiben

Ein Projekt beginnt oft mit ein paar Zeilen darüber, was Ihnen vorschwebt. Während Sie arbeiten, werden daraus eine Sammlung von Quellen, Entwürfen, Spezifikationen und Entscheidungen. OpenWriter lässt Sie sie visuell bearbeiten oder direkt in Markdown arbeiten.

Halten Sie die Begründung neben das Ergebnis. Wenn Sie ein Kapitel streichen, ein Layout ändern oder eine Spezifikation überarbeiten, erspart Ihnen eine kurze Notiz, warum, die Rückkehr zur selben Frage Monate später. Sie können die Arbeit in einer anderen Sitzung, mit einem anderen Modell oder in jedem Editor fortsetzen, der Markdown liest.

## Verbinden

Finden Sie eine Stelle über ihre Wörter oder ihre Bedeutung. Sie entscheiden, welche Projekte ihr Wissen teilen, sodass ein Artikel aus einem Recherchearchiv schöpfen kann und ein Folgeband auf einen früheren Band verweisen kann.

Geben Sie dem Assistenten über die Projektanweisungen eine Rolle. Für ein redaktionelles Projekt könnten Sie dies in Ihre Kontextdatei schreiben.

> Arbeite als mein Lektor. Prüfe Tatsachenbehauptungen anhand der Quellen in diesem Projekt. Markiere alles, was du nicht überprüfen kannst. Lass direkte Zitate unverändert und schlage Kürzungen dort vor, wo ich mich wiederhole.

Sie können Anwendungen auch über das Model Context Protocol (MCP) verbinden. Die Werkzeuge und Berechtigungen einer Verbindung bestimmen, was der Assistent außerhalb von OpenWriter tun kann.

## Erschaffen

### Einen Blog führen, von der Recherche bis zur Veröffentlichung

Halten Sie einen Redaktionskalender, einen Styleguide und einen Ordner mit Quellen neben Ihren Entwürfen. Speichern Sie Webseiten für die Recherche offline und bitten Sie den Assistenten dann, einen neuen Beitrag mit Ihren Notizen abzugleichen und verwandte Beiträge zu finden, die einen Link verdienen.

Mit einer MCP-Verbindung zu Ihrer Veröffentlichungsplattform können Sie den Beitrag als Entwurf an das CMS senden, die Vorschau prüfen und ihn direkt aus OpenWriter veröffentlichen. Wenn Sie später zum Thema zurückkehren, sind die Quellen und redaktionellen Entscheidungen noch in Ihrem Projekt.

### Ein Portfolio in ein Designbriefing und bearbeitbare Layouts verwandeln

Bei einer Portfolio-Neugestaltung, an der wir gearbeitet haben, verkaufte die Künstlerin Gemälde auf Anfrage. Wir baten den Assistenten, die bestehende Website zu erkunden, die Biografie der Künstlerin zu lesen und festzuhalten, wie Besucher ein Werk entdeckten und ein Angebot anfragten. Die Browser-Werkzeuge können eine ganze Seite oder ein einzelnes Element als visuelle Referenz aufnehmen.

Wir hielten die Ergebnisse in einer Markdown-Datei fest und die Designrichtung in einer anderen. Mit dem über MCP verbundenen OpenPencil erzeugte der Assistent bearbeitbare Layouts für Desktop und Mobil, darunter einen Katalog und eine Werkseite. Ob Preise angezeigt werden sollen, blieb für die Künstlerin eine offene Frage.

Ein frühes Layout wiederholte Jahr und Maße jedes Gemäldes an drei Stellen. Wir fassten sie in einer Tabelle zusammen und hielten den Grund in den Designnotizen fest. Wer die Website baut, kann nun sehen, warum diese Tabelle dort steht.

### Ein Gerät, seine Oberfläche und seine Firmware koordinieren

Stellen Sie sich vor, Sie entwerfen ein ESP32-Gerät mit Touchscreen. Die Display-Spezifikation gibt der Designerin eine Leinwandgröße, dem Elektronikingenieur einen Stecker und eine zu prüfende Pinbelegung und der Firmware-Entwicklerin eine Auflösung und ein Farbformat, das zu unterstützen ist.

Mit passenden Integrationen könnten Sie OpenPencil für die Oberfläche, ein PCB-Designwerkzeug für die Elektronik und einen Programmieragenten für die LVGL-Umsetzung nutzen. Wenn das Display von 320 × 240 auf 480 × 320 wechselt, bitten Sie den Assistenten, die Auswirkungen durch die Dokumente zu verfolgen und für jede Disziplin eine Prüfliste vorzubereiten.

## Wie die Agenten zusammenarbeiten

OpenWriter kann sowohl MCP-Client als auch MCP-Server sein.


| Verbindung                                                          | Was sie Ihnen ermöglicht                                                                                                                                     |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| OpenWriter verbindet sich mit einem externen MCP-Server             | Gibt dem eingebauten Assistenten die Werkzeuge einer anderen Anwendung, etwa OpenPencil, um an einem Design zu arbeiten.                                     |
| Ein externer Agent verbindet sich mit dem MCP-Server von OpenWriter | Lässt Claude Code, Codex, OpenCode oder einen IDE-Client im Projektwissen suchen, Dokumente bearbeiten und Arbeit an den eingebauten Assistenten delegieren. |


Um einen externen Agenten zu verbinden, kopieren Sie die Konfiguration aus **Einstellungen → Agenten (MCP)** in den Client.

Wenn zum Beispiel ein Programmieragent eine Funktion umsetzt, kann er `ask_agent` aufrufen, damit OpenWriter parallel die zugehörige Anleitung schreibt. Die Anfrage öffnet einen Chat, der dem aufrufenden Agenten zugeordnet ist, und nutzt die Anweisungen, Fähigkeiten und das Gedächtnis des Projekts. Der Aufrufer findet dieses Gespräch mit `list_chats` und prüft die letzten Nachrichten mit `read_chat`.

Beide Agenten können `search_knowledge` verwenden, um die relevanten Stellen abzurufen, auch Material aus anderen Projekten, die Sie freigeben. Eine Anleitung kann die Dokumentation des Ursprungsprojekts heranziehen, auch wenn dieses Projekt geschlossen ist. Sie können die Änderungen im Editor prüfen und annehmen oder ablehnen.

## Was es kann

**Schreiben.** Rich-Text-Bearbeitung mit Markdown als nativem Format, Quellansicht, Suchen und Ersetzen, Notizen und Lesezeichen, Dokumentverlauf, Import von DOCX und PDF, Export nach DOCX, PDF oder in eine eigenständige Markdown-Datei und ein Textleser für jede andere Textdatei. → [Dokumente und Editor](docs/guide/documents-and-editor.md)

**Delegieren und prüfen.** Ein Assistent, der korrigiert, umschreibt, zusammenfasst und bearbeitet, mit Schnellaktionen, Schreibfähigkeiten, Projektgedächtnis und mehreren KI-Anbietern (Ollama, Ollama Cloud, OpenRouter, Codex, Claude, Gemini). Nachrichten, die während der Arbeit geschrieben werden, warten in einer Warteschlange oder fließen in die laufende Arbeit ein. Schnellaktionen gehören Ihnen zur Bearbeitung, und ein Projekt kann eigene haben, die in einem Zug aus einem anderen Projekt importiert werden. Jede Änderung wird an Ort und Stelle angewendet und markiert, damit Sie sie annehmen oder ablehnen. Sie können pro Projekt auch automatisches Annehmen und Speichern einschalten. Die Schreibtemperatur und wie viel der Assistent tun darf, werden pro Projekt eingestellt, und ein unterbrochener Durchgang kann ab seinem letzten Schritt fortgesetzt werden. → [Der Assistent](docs/guide/assistant.md)

**Finden.** Suche nach Wörtern und nach Bedeutung, in einem Projekt oder in allen, mit einem Modell, das auf Ihrem Rechner läuft und nur heruntergeladen wird, wenn Sie es verlangen. Ein Schalter für ganze Wörter macht daraus eine exakte Suche, wenn Sie einen Namen, einen Ausdruck oder ein Zitat genau so suchen. Hat der Rechner mehr als eine Grafikkarte, wählen Sie, welche die Suche nach Bedeutung nutzt. Webseiten lassen sich in einem Projekt speichern und offline durchsuchen. → [Wissen](docs/guide/knowledge.md)

**Alles auf einmal sehen.** Die Projekt-Home ist ein Netz aller Ihrer Projekte, verbunden, wenn ihre Inhalte in der Bedeutung nahe beieinanderliegen, mit einer Suche, die wie die eines Agenten arbeitet, und Blasen, die je nach Relevanz in Ampelfarben aufleuchten. → [Projekt-Home](docs/guide/projects-home.md)

**Organisieren.** Projekte mit Datei-Explorer, Unterprojekten, verknüpften Dokumenten und eigenem Symbol. Arbeitsbereiche filtern, welche Projekte Sie, der Assistent und die Agenten sehen. → [Projekte](docs/guide/projects.md) · [Arbeitsbereiche](docs/guide/workspaces.md)

**Wissen gezielt teilen.** Wählen Sie, welche Projekte indexiert werden und welche Stellen mit anderen Projekten teilen dürfen. → [Externe Agenten (MCP)](docs/guide/external-agents.md)

**Integrieren.** Dateizuordnungen und der Ordner-Eintrag im Dateimanager, ein integrierter Browser mit Leseansicht, mehrere Fenster auf verschiedenen Projekten, Updates nach Ihrem Zeitplan. → [Die Anwendung und das System](docs/guide/system.md)

Die Oberfläche ist in Englisch, Italienisch, Französisch, Spanisch, Deutsch und Portugiesisch verfügbar, mit Themen, Akzentfarben und Typografie, die Sie ändern können.

## Datenschutz

Sie können schreiben, Projekte organisieren, Notizen machen und nach Stichwörtern suchen – ohne Konto und ohne KI-Anbieter. Die Suche nach Bedeutung läuft lokal auf Ihrer CPU oder einer von Ihnen gewählten GPU. Das Modellpaket wird auf Anfrage heruntergeladen, und Index und Vektoren bleiben auf Ihrem Rechner.

Wählen Sie ein lokales Ollama-Modell für die lokale Inferenz. Wenn Sie ein entferntes Modell, einen externen Agenten oder ein verbundenes Werkzeug nutzen, können die Inhalte seiner Anfragen Ihren Rechner verlassen. Bedenken Sie, was ein Screenshot oder ein Dokumentauszug enthält, bevor Sie ihn teilen.

Der eingebaute MCP-Server ist optional, hört auf `127.0.0.1` und verlangt ein Token. Einzelheiten im [Datenschutzleitfaden](docs/guide/privacy.md).

## Erste Schritte

Gebaut mit Electron, React, Vite, Tailwind CSS und Tiptap.

OpenWriter läuft unter Windows (Installer), macOS (DMG) und Linux (AppImage, DEB). Fertige Builds stehen auf der [Seite der Veröffentlichungen](https://github.com/achilleterzo/OpenWriter/releases); der eigene Bau braucht die folgenden Schritte.

Voraussetzungen: Node.js 22 oder neuer und npm. Führen Sie die Befehle unten in dem Ordner aus, in den Sie das Repository geklont haben, wie auch immer er heißt:

```bash
npm install
npm run dev
```

Der Entwicklungsbefehl startet Vite und öffnet die Electron-Anwendung. Änderungen in `src/` werden automatisch neu geladen. Änderungen in `electron/` erfordern einen Neustart des Entwicklungsbefehls. Die Dateizuordnungen und der Ordner-Eintrag werden in der Entwicklungsversion nicht registriert. Installieren Sie einen Build, um sie auszuprobieren.

Die Unit-Tests laufen mit `npm run test:unit`. Der Befehl `npm test` führt auch den Produktionsbau aus. Einige semantische Tests laufen gegen das echte Modell und werden übersprungen, wenn `OW_SEMANTIC_PACK` nicht auf einen installierten Paketordner zeigt.

Um lokal einen Produktionsbau zu erstellen und auszuführen:

```bash
npm run build
npm start
```

## Dokumentation

- [Technische Dokumentation](docs/README.md): die Architektur, die Speicherung der Projekte, die Werkzeuge des Assistenten, der Entwicklungsablauf und der Veröffentlichungsprozess, mit einer Referenzseite für jede Quelldatei.
- Die Funktionsleitfäden, eine Seite pro Bereich: [Dokumente und Editor](docs/guide/documents-and-editor.md), [der Assistent](docs/guide/assistant.md), [externe Agenten (MCP)](docs/guide/external-agents.md), [Projekte](docs/guide/projects.md), [Projekt-Home](docs/guide/projects-home.md), [Arbeitsbereiche](docs/guide/workspaces.md), [Wissen](docs/guide/knowledge.md), [die Anwendung und das System](docs/guide/system.md), [Datenschutz](docs/guide/privacy.md).
- [Designnotizen](docs/design/workspaces.md): die Entscheidungen vor dem Bau.

Die gesamte Projektdokumentation in `docs/` wurde mit OpenWriter selbst erstellt, mit seinem Editor und seinem KI-Assistenten.

## Bauen und veröffentlichen

```bash
npm run dist:desktop  # Windows
npm run dist:mac      # macOS
npm run dist:linux    # Linux
```

Ein `v*`-Tag oder ein von Hand gestarteter `Build Desktop App`-Workflow führt Lint und Tests aus, baut die Pakete für Windows, Linux und macOS und veröffentlicht sie als Assets der GitHub-Veröffentlichung. Die Schritte stehen in der [technischen Dokumentation](docs/README.md#releases).

## Mitwirken

Issues und Pull Requests sind willkommen. Siehe [CONTRIBUTING.md](CONTRIBUTING.md) für den Projektaufbau, die Code-Konventionen, die Dokumentationsanforderungen und die Hinweise zum Melden eines Fehlers.

Bevor Sie einen Pull Request öffnen, führen Sie aus:

```bash
npm run lint
npm test
```

Halten Sie Änderungen überschaubar und fügen Sie eine klare Beschreibung des sichtbaren Verhaltens bei, das sie betreffen.

## Lizenz

OpenWriter wird unter der MIT-Lizenz veröffentlicht. Die vollständigen Bedingungen stehen in [LICENSE](LICENSE).

## Unterstützen

Wenn Sie dieses Projekt nützlich finden und seine Entwicklung unterstützen möchten:

[![Spendier mir einen Kaffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/achilleterb)

