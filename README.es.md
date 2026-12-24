# OpenWriter

**Write. Connect. Create.**

**Español** · [English](README.md) · [Italiano](README.it.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Português](README.pt.md)

[![Colaborador de XERJ Corpus Hub](https://hub.xerj.org/contributors/achilleterzo/badge.svg)](https://hub.xerj.org/contributors/achilleterzo)

**Un espacio de trabajo local, basado en documentos, para la creación asistida por IA.**

Escribe una historia, lleva un blog, rediseña un sitio web o planifica un producto físico. OpenWriter mantiene juntas tus investigaciones, borradores y decisiones en Markdown simple, en tu ordenador. Conecta un asistente de IA y las herramientas que ya usas para convertir esos documentos en trabajos publicados, diseños editables o prototipos funcionales.

[Descargar OpenWriter](https://github.com/achilleterzo/OpenWriter/releases) · [Ejecutar desde el código fuente](#para-empezar) · [Documentación](#documentación)

## Escribe

Un proyecto suele empezar con unas pocas líneas sobre lo que tienes en mente. Mientras trabajas, esas líneas se convierten en una colección de fuentes, borradores, especificaciones y decisiones. OpenWriter te permite editarlas visualmente o trabajar directamente en Markdown.

Mantén el razonamiento junto al resultado. Si descartas un capítulo, cambias un diseño o revisas una especificación, una breve nota que explique por qué te evita volver sobre la misma pregunta meses después. Puedes retomar el trabajo en otra sesión, con otro modelo o en cualquier editor que lea Markdown.

## Conecta

Encuentra un pasaje por sus palabras o por su significado. Tú decides qué proyectos comparten su conocimiento, de modo que un artículo puede apoyarse en un archivo de investigación y una secuela puede remitirse a un volumen anterior.

Dale un papel al asistente mediante las instrucciones del proyecto. Para un proyecto editorial, podrías escribir esto en tu archivo de contexto.

> Actúa como mi editor. Comprueba las afirmaciones fácticas con las fuentes de este proyecto. Señala todo lo que no puedas verificar. Mantén intactas las citas directas y propón recortes donde me repito.

También puedes conectar aplicaciones mediante el Model Context Protocol (MCP). Las herramientas y los permisos que aporta una conexión determinan qué puede hacer el asistente fuera de OpenWriter.

## Crea

### Lleva un blog, de la investigación a la publicación

Mantén un calendario editorial, una guía de estilo y una carpeta de fuentes junto a tus borradores. Guarda páginas web para investigar sin conexión y luego pide al asistente que revise un artículo nuevo con tus notas y que encuentre entradas relacionadas que merezca la pena enlazar.

Con una conexión MCP compatible con tu plataforma de publicación, puedes enviar el artículo al CMS como borrador, revisar la vista previa y publicarlo directamente desde OpenWriter. La próxima vez que vuelvas al tema, las fuentes y las decisiones editoriales siguen en tu proyecto.

### Convierte un portafolio en un brief de diseño y en maquetas editables

En un rediseño de portafolio en el que trabajamos, la artista vendía cuadros por presupuesto. Pedimos al asistente que explorara el sitio existente, leyera la biografía de la artista y documentara cómo descubrían los visitantes una obra y pedían un presupuesto. Las herramientas de navegador pueden capturar una página entera o un solo elemento como referencia visual.

Guardamos los hallazgos en un archivo Markdown y la dirección de diseño en otro. Con OpenPencil conectado mediante MCP, el asistente produjo maquetas editables para escritorio y móvil, incluidos un catálogo y una página de obra. Si mostrar los precios siguió siendo una cuestión abierta para la artista.

Una primera maqueta repetía el año y las dimensiones de cada cuadro en tres sitios. Los reunimos en una sola tabla y anotamos el motivo en las notas de diseño. Quien construya el sitio puede ahora ver por qué está esa tabla.

### Coordina un dispositivo, su interfaz y su firmware

Imagina que diseñas un dispositivo ESP32 con pantalla táctil. La especificación de la pantalla da al diseñador un tamaño de lienzo, al ingeniero electrónico un conector y una asignación de pines que comprobar, y al desarrollador de firmware una resolución y un formato de color que soportar.

Con las integraciones adecuadas, podrías usar OpenPencil para la interfaz, una herramienta de diseño de PCB para la electrónica y un agente de programación para la implementación en LVGL. Si la pantalla pasa de 320 × 240 a 480 × 320, pide al asistente que rastree el impacto en los documentos y que prepare una lista de comprobación para cada disciplina.

## Cómo trabajan juntos los agentes

OpenWriter puede actuar tanto de cliente MCP como de servidor MCP.


| Conexión                                                   | Qué te permite hacer                                                                                                                                             |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenWriter se conecta a un servidor MCP externo            | Da al asistente integrado las herramientas de otra aplicación, como OpenPencil, para trabajar en un diseño.                                                      |
| Un agente externo se conecta al servidor MCP de OpenWriter | Permite a Claude Code, Codex, OpenCode o a un cliente de IDE buscar en el conocimiento del proyecto, editar documentos y delegar trabajo al asistente integrado. |


Para conectar un agente externo, copia la configuración de **Ajustes → Agentes (MCP)** en el cliente.

Por ejemplo, mientras un agente de programación implementa una función, puede llamar a `ask_agent` para que OpenWriter redacte en paralelo la guía correspondiente. La solicitud abre un chat atribuido al agente que llama y usa las instrucciones, las habilidades y la memoria del proyecto. Quien ha llamado puede encontrar esa conversación con `list_chats` y revisar sus últimos mensajes con `read_chat`.

Ambos agentes pueden usar `search_knowledge` para recuperar los pasajes pertinentes, incluido el material de otros proyectos que decidas compartir. Una guía puede apoyarse en la documentación del proyecto de origen incluso cuando ese proyecto está cerrado. Puedes revisar los cambios en el editor y aceptarlos o rechazarlos.

## Qué hace

**Escribe.** Edición de texto enriquecido con Markdown como formato nativo, vista de código fuente, buscar y reemplazar, notas y marcadores, historial de documentos, importación de DOCX y PDF, exportación a DOCX, PDF o a un archivo Markdown autónomo, y un lector de texto para cualquier otro archivo de texto. → [Documentos y editor](docs/guide/documents-and-editor.md)

**Delega y revisa.** Un asistente que corrige, reescribe, resume y edita, con acciones rápidas, habilidades de escritura, memoria de proyecto y varios proveedores de IA (Ollama, Ollama Cloud, OpenRouter, Codex, Claude, Gemini). Los mensajes escritos mientras trabaja esperan en cola o se incorporan al trabajo en curso. Las acciones rápidas son tuyas para editar, y un proyecto puede tener las suyas, importadas de una vez desde otro proyecto. Cada cambio se aplica en el sitio y se marca para que lo aceptes o lo rechaces. También puedes activar la aceptación y el guardado automáticos por proyecto. La temperatura de escritura y cuánto puede hacer el asistente se ajustan por proyecto, y un turno interrumpido puede reanudarse desde su último paso. → [El asistente](docs/guide/assistant.md)

**Encuentra.** Búsqueda por palabras y por significado, en un proyecto o en todos, con un modelo que se ejecuta en tu ordenador y se descarga solo si lo pides. Un interruptor de palabras completas la convierte en una búsqueda exacta, cuando quieres un nombre, una expresión o una cita tal como están. Si el ordenador tiene más de una tarjeta gráfica, eliges cuál usa la búsqueda por significado. Las páginas web se pueden guardar en un proyecto y buscar sin conexión. → [Conocimiento](docs/guide/knowledge.md)

**Velo todo a la vez.** La Home de proyectos es una red de todos tus proyectos, enlazados cuando sus contenidos son cercanos en significado, con una búsqueda que funciona como la de un agente y burbujas que se encienden con los colores del semáforo según la relevancia. → [Home de proyectos](docs/guide/projects-home.md)

**Organiza.** Proyectos con explorador de archivos, subproyectos, documentos vinculados y un icono propio. Los espacios de trabajo filtran qué proyectos ven tú, el asistente y los agentes. → [Proyectos](docs/guide/projects.md) · [Espacios de trabajo](docs/guide/workspaces.md)

**Comparte el conocimiento de forma selectiva.** Elige qué proyectos indexar y cuáles pueden compartir pasajes con otros proyectos. → [Agentes externos (MCP)](docs/guide/external-agents.md)

**Integra.** Asociaciones de archivos y la entrada de carpeta del gestor de archivos, un navegador integrado con vista de lectura, varias ventanas en proyectos distintos, actualizaciones cuando tú quieras. → [La aplicación y el sistema](docs/guide/system.md)

La interfaz está disponible en inglés, italiano, francés, español, alemán y portugués, con temas, colores de acento y tipografía que puedes cambiar.

## Privacidad

Puedes escribir, organizar proyectos, tomar notas y buscar por palabra clave sin cuenta y sin proveedor de IA. La búsqueda por significado se ejecuta en local en tu CPU o en una GPU que elijas. El paquete del modelo se descarga a petición, y el índice y los vectores se quedan en tu ordenador.

Elige un modelo Ollama local para la inferencia local. Cuando usas un modelo remoto, un agente externo o una herramienta conectada, el contenido incluido en sus peticiones puede salir de tu ordenador. Piensa en qué contiene una captura de pantalla o un fragmento de documento antes de compartirlo.

El servidor MCP integrado es opcional, escucha en `127.0.0.1` y requiere un token. Consulta la [guía de privacidad](docs/guide/privacy.md) para más detalles.

## Para empezar

Creado con Electron, React, Vite, Tailwind CSS y Tiptap.

OpenWriter funciona en Windows (instalador), macOS (DMG) y Linux (AppImage, DEB). Las compilaciones listas están en la [página de versiones](https://github.com/achilleterzo/OpenWriter/releases); compilarlo uno mismo requiere los pasos de abajo.

Requisitos: Node.js 22 o posterior y npm. Ejecuta los comandos de abajo en la carpeta donde clonaste el repositorio, como quiera que la hayas llamado:

```bash
npm install
npm run dev
```

El comando de desarrollo inicia Vite y abre la aplicación Electron. Los cambios en `src/` se recargan solos. Los cambios en `electron/` requieren reiniciar el comando de desarrollo. Las asociaciones de archivos y la entrada de carpeta no se registran en la versión de desarrollo. Instala una compilación para probarlas.

Las pruebas unitarias se ejecutan con `npm run test:unit`. El comando `npm test` ejecuta también la compilación de producción. Algunas pruebas semánticas se ejecutan contra el modelo real y se omiten a menos que `OW_SEMANTIC_PACK` apunte a una carpeta de paquete instalada.

Para crear y ejecutar en local una compilación de producción:

```bash
npm run build
npm start
```

## Documentación

- [Documentación técnica](docs/README.md): la arquitectura, el almacenamiento de los proyectos, las herramientas del asistente, el flujo de desarrollo y el proceso de publicación, con una página de referencia para cada archivo fuente.
- Las guías de funciones, una página por área: [documentos y editor](docs/guide/documents-and-editor.md), [el asistente](docs/guide/assistant.md), [agentes externos (MCP)](docs/guide/external-agents.md), [proyectos](docs/guide/projects.md), [Home de proyectos](docs/guide/projects-home.md), [espacios de trabajo](docs/guide/workspaces.md), [conocimiento](docs/guide/knowledge.md), [la aplicación y el sistema](docs/guide/system.md), [privacidad](docs/guide/privacy.md).
- [Notas de diseño](docs/design/workspaces.md): las decisiones tomadas antes de construir.

Toda la documentación del proyecto en `docs/` se produjo con el propio OpenWriter, usando su editor y su asistente de IA.

## Compilar y publicar

```bash
npm run dist:desktop  # Windows
npm run dist:mac      # macOS
npm run dist:linux    # Linux
```

Empujar una etiqueta `v*`, o iniciar a mano el flujo de trabajo `Build Desktop App`, ejecuta lint y pruebas, compila los paquetes para Windows, Linux y macOS y los publica como recursos de la versión de GitHub. Los pasos están en la [documentación técnica](docs/README.md#releases).

## Contribuir

Las incidencias y las pull request son bienvenidas. Consulta [CONTRIBUTING.md](CONTRIBUTING.md) para la estructura del proyecto, las convenciones de código, los requisitos de documentación y las pautas para informar de un error.

Antes de abrir una pull request, ejecuta:

```bash
npm run lint
npm test
```

Mantén los cambios acotados e incluye una descripción clara del comportamiento visible para el usuario que afectan.

## Licencia

OpenWriter se publica bajo la licencia MIT. Consulta [LICENSE](LICENSE) para los términos completos.

## Apoya

Si este proyecto te resulta útil y quieres apoyar su desarrollo:

[![Invítame a un café](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/achilleterb)

