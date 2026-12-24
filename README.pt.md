# OpenWriter

**Write. Connect. Create.**

**Português** · [English](README.md) · [Italiano](README.it.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

[![Contribuidor do XERJ Corpus Hub](https://hub.xerj.org/contributors/achilleterzo/badge.svg)](https://hub.xerj.org/contributors/achilleterzo)

**Um espaço de trabalho local, feito de documentos, para a criação assistida por IA.**

Escreva uma história, mantenha um blog, redesenhe um site ou planeie um produto físico. O OpenWriter mantém as suas pesquisas, rascunhos e decisões juntos em Markdown simples, no seu computador. Ligue um assistente de IA e as ferramentas que já usa para transformar esses documentos em trabalhos publicados, layouts editáveis ou protótipos funcionais.

[Transferir o OpenWriter](https://github.com/achilleterzo/OpenWriter/releases) · [Executar a partir do código-fonte](#para-começar) · [Documentação](#documentação)

## Escrever

Um projeto começa muitas vezes com algumas linhas sobre o que tem em mente. À medida que trabalha, essas linhas tornam-se uma coleção de fontes, rascunhos, especificações e decisões. O OpenWriter deixa-o editá-las visualmente ou trabalhar diretamente em Markdown.

Mantenha o raciocínio ao lado do resultado. Se corta um capítulo, muda um layout ou revê uma especificação, uma breve nota a explicar porquê poupa-lhe voltar à mesma pergunta meses depois. Pode retomar o trabalho noutra sessão, com outro modelo ou em qualquer editor que leia Markdown.

## Ligar

Encontre uma passagem pelas palavras ou pelo significado. É você que decide que projetos partilham o seu conhecimento, para que um artigo possa apoiar-se num arquivo de pesquisa e uma sequela possa remeter para um volume anterior.

Dê um papel ao assistente através das instruções do projeto. Para um projeto editorial, poderia escrever isto no seu ficheiro de contexto.

> Assume o papel de meu editor. Confirma as afirmações factuais com as fontes deste projeto. Assinala tudo o que não conseguires verificar. Mantém intactas as citações diretas e sugere cortes onde me repito.

Também pode ligar aplicações através do Model Context Protocol (MCP). As ferramentas e as permissões que uma ligação fornece determinam o que o assistente pode fazer fora do OpenWriter.

## Criar

### Manter um blog, da pesquisa à publicação

Mantenha um calendário editorial, um guia de estilo e uma pasta de fontes ao lado dos rascunhos. Guarde páginas web para pesquisar offline e depois peça ao assistente para verificar um artigo novo com as suas notas e para encontrar publicações relacionadas que valha a pena ligar.

Com uma ligação MCP compatível com a sua plataforma de publicação, pode enviar o artigo para o CMS como rascunho, rever a pré-visualização e publicá-lo diretamente a partir do OpenWriter. Da próxima vez que voltar ao tema, as fontes e as decisões editoriais continuam no projeto.

### Transformar um portfólio num briefing de design e em layouts editáveis

Num redesenho de portfólio em que trabalhámos, a artista vendia quadros por orçamento. Pedimos ao assistente para explorar o site existente, ler a biografia da artista e documentar como os visitantes descobriam uma obra e pediam um orçamento. As ferramentas de navegador podem capturar uma página inteira ou um único elemento como referência visual.

Guardámos os resultados num ficheiro Markdown e a direção de design noutro. Com o OpenPencil ligado por MCP, o assistente produziu layouts editáveis para computador e telemóvel, incluindo um catálogo e uma página de obra. Mostrar os preços continuou a ser uma questão em aberto para a artista.

Um primeiro layout repetia o ano e as dimensões de cada quadro em três sítios. Reunimo-los numa única tabela e registámos o motivo nas notas de design. Quem construir o site pode agora ver porque é que essa tabela está lá.

### Coordenar um dispositivo, a sua interface e o seu firmware

Imagine que desenha um dispositivo ESP32 com ecrã tátil. A especificação do ecrã dá ao designer um tamanho de tela, ao engenheiro eletrónico um conector e uma atribuição de pinos para verificar, e ao programador de firmware uma resolução e um formato de cor a suportar.

Com as integrações adequadas, poderia usar o OpenPencil para a interface, uma ferramenta de design de PCB para a eletrónica e um agente de programação para a implementação em LVGL. Se o ecrã passar de 320 × 240 para 480 × 320, peça ao assistente para seguir o impacto nos documentos e preparar uma lista de verificação para cada disciplina.

## Como os agentes trabalham juntos

O OpenWriter pode ser tanto cliente MCP como servidor MCP.


| Ligação                                                 | O que lhe permite fazer                                                                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| O OpenWriter liga-se a um servidor MCP externo          | Dá ao assistente integrado as ferramentas de outra aplicação, como o OpenPencil, para trabalhar num design.                                                              |
| Um agente externo liga-se ao servidor MCP do OpenWriter | Permite ao Claude Code, ao Codex, ao OpenCode ou a um cliente de IDE pesquisar no conhecimento do projeto, editar documentos e delegar trabalho no assistente integrado. |


Para ligar um agente externo, copie a configuração de **Definições → Agentes (MCP)** para o cliente.

Por exemplo, enquanto um agente de programação implementa uma funcionalidade, pode chamar `ask_agent` para que o OpenWriter redija em paralelo o guia correspondente. O pedido abre uma conversa atribuída ao agente que chama e usa as instruções, as competências e a memória do projeto. Quem chamou pode encontrar essa conversa com `list_chats` e verificar as últimas mensagens com `read_chat`.

Ambos os agentes podem usar `search_knowledge` para obter as passagens relevantes, incluindo material de outros projetos que escolha partilhar. Um guia pode apoiar-se na documentação do projeto de origem mesmo quando esse projeto está fechado. Pode rever as alterações no editor e aceitá-las ou rejeitá-las.

## O que faz

**Escrever.** Edição de texto formatado com o Markdown como formato nativo, vista de código-fonte, localizar e substituir, notas e marcadores, histórico de documentos, importação de DOCX e PDF, exportação para DOCX, PDF ou para um ficheiro Markdown autónomo, e um leitor de texto para qualquer outro ficheiro de texto. → [Documentos e editor](docs/guide/documents-and-editor.md)

**Delegar e rever.** Um assistente que corrige, reescreve, resume e edita, com ações rápidas, competências de escrita, memória de projeto e vários fornecedores de IA (Ollama, Ollama Cloud, OpenRouter, Codex, Claude, Gemini). As mensagens escritas enquanto trabalha esperam numa fila ou entram no trabalho em curso. As ações rápidas são suas para editar, e um projeto pode ter as suas, importadas de uma vez a partir de outro projeto. Cada alteração é aplicada no local e marcada para que a aceite ou rejeite. Também pode ativar a aceitação e o salvamento automáticos por projeto. A temperatura da escrita e o quanto o assistente pode fazer definem-se por projeto, e um turno interrompido pode retomar a partir do último passo. → [O assistente](docs/guide/assistant.md)

**Encontrar.** Pesquisa por palavras e por significado, num projeto ou em todos, com um modelo que corre no seu computador e só é transferido se o pedir. Um interruptor de palavras inteiras transforma-a numa pesquisa exata, quando procura um nome, uma expressão ou uma citação tal como estão. Se o computador tiver mais do que uma placa gráfica, escolhe qual usa a pesquisa por significado. As páginas web podem ser guardadas num projeto e pesquisadas offline. → [Conhecimento](docs/guide/knowledge.md)

**Ver tudo ao mesmo tempo.** A Home de projetos é uma rede de todos os seus projetos, ligados quando os seus conteúdos estão próximos no significado, com uma pesquisa que funciona como a de um agente e bolhas que se acendem nas cores do semáforo conforme a relevância. → [Home de projetos](docs/guide/projects-home.md)

**Organizar.** Projetos com explorador de ficheiros, subprojetos, documentos ligados e um ícone próprio. Os espaços de trabalho filtram os projetos que vê você, o assistente e os agentes. → [Projetos](docs/guide/projects.md) · [Espaços de trabalho](docs/guide/workspaces.md)

**Partilhar o conhecimento de forma seletiva.** Escolha que projetos indexar e quais podem partilhar passagens com outros projetos. → [Agentes externos (MCP)](docs/guide/external-agents.md)

**Integrar.** Associações de ficheiros e a entrada de pasta do gestor de ficheiros, um navegador integrado com vista de leitura, várias janelas em projetos diferentes, atualizações quando quiser. → [A aplicação e o sistema](docs/guide/system.md)

A interface está disponível em inglês, italiano, francês, espanhol, alemão e português, com temas, cores de destaque e tipografia que pode mudar.

## Privacidade

Pode escrever, organizar projetos, tomar notas e pesquisar por palavra-chave sem conta e sem fornecedor de IA. A pesquisa por significado corre localmente no seu processador ou numa GPU que escolher. O pacote do modelo transfere-se a pedido, e o índice e os vetores ficam no seu computador.

Escolha um modelo Ollama local para a inferência local. Quando usa um modelo remoto, um agente externo ou uma ferramenta ligada, o conteúdo incluído nos seus pedidos pode sair do seu computador. Considere o que contém uma captura de ecrã ou um extrato de documento antes de o partilhar.

O servidor MCP integrado é opcional, escuta em `127.0.0.1` e exige um token. Veja o [guia de privacidade](docs/guide/privacy.md) para os detalhes.

## Para começar

Criado com Electron, React, Vite, Tailwind CSS e Tiptap.

O OpenWriter funciona em Windows (instalador), macOS (DMG) e Linux (AppImage, DEB). As compilações prontas estão na [página das versões](https://github.com/achilleterzo/OpenWriter/releases); compilá-lo você mesmo exige os passos abaixo.

Requisitos: Node.js 22 ou mais recente e npm. Execute os comandos abaixo na pasta onde clonou o repositório, seja qual for o nome que lhe deu:

```bash
npm install
npm run dev
```

O comando de desenvolvimento inicia o Vite e abre a aplicação Electron. As alterações em `src/` recarregam automaticamente. As alterações em `electron/` exigem reiniciar o comando de desenvolvimento. As associações de ficheiros e a entrada de pasta não são registadas na versão de desenvolvimento. Instale uma compilação para as experimentar.

Os testes unitários correm com `npm run test:unit`. O comando `npm test` corre também a compilação de produção. Alguns testes semânticos correm contra o modelo real e são ignorados a menos que `OW_SEMANTIC_PACK` aponte para uma pasta de pacote instalada.

Para criar e executar localmente uma compilação de produção:

```bash
npm run build
npm start
```

## Documentação

- [Documentação técnica](docs/README.md): a arquitetura, o armazenamento dos projetos, as ferramentas do assistente, o fluxo de desenvolvimento e o processo de lançamento, com uma página de referência para cada ficheiro-fonte.
- Os guias das funcionalidades, uma página por área: [documentos e editor](docs/guide/documents-and-editor.md), [o assistente](docs/guide/assistant.md), [agentes externos (MCP)](docs/guide/external-agents.md), [projetos](docs/guide/projects.md), [Home de projetos](docs/guide/projects-home.md), [espaços de trabalho](docs/guide/workspaces.md), [conhecimento](docs/guide/knowledge.md), [a aplicação e o sistema](docs/guide/system.md), [privacidade](docs/guide/privacy.md).
- [Notas de design](docs/design/workspaces.md): as decisões tomadas antes de construir.

Toda a documentação do projeto em `docs/` foi produzida com o próprio OpenWriter, usando o seu editor e o seu assistente de IA.

## Compilar e publicar

```bash
npm run dist:desktop  # Windows
npm run dist:mac      # macOS
npm run dist:linux    # Linux
```

Enviar uma etiqueta `v*`, ou iniciar à mão o fluxo de trabalho `Build Desktop App`, corre lint e testes, compila os pacotes para Windows, Linux e macOS e publica-os como recursos da versão do GitHub. Os passos estão na [documentação técnica](docs/README.md#releases).

## Contribuir

Issues e pull requests são bem-vindos. Veja [CONTRIBUTING.md](CONTRIBUTING.md) para a estrutura do projeto, as convenções de código, os requisitos de documentação e as indicações para reportar um erro.

Antes de abrir uma pull request, execute:

```bash
npm run lint
npm test
```

Mantenha as alterações delimitadas e inclua uma descrição clara do comportamento visível para o utilizador que elas alteram.

## Licença

O OpenWriter é publicado sob a licença MIT. Veja [LICENSE](LICENSE) para os termos completos.

## Apoiar

Se achar este projeto útil e quiser apoiar o seu desenvolvimento:

[![Oferece-me um café](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/achilleterb)

