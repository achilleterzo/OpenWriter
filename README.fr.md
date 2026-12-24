# OpenWriter

**Write. Connect. Create.**

**Français** · [English](README.md) · [Italiano](README.it.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [Português](README.pt.md)

[![Contributeur du XERJ Corpus Hub](https://hub.xerj.org/contributors/achilleterzo/badge.svg)](https://hub.xerj.org/contributors/achilleterzo)

**Un espace de travail local, centré sur les documents, pour la création assistée par IA.**

Écrivez une histoire, tenez un blog, refondez un site web ou concevez un produit physique. OpenWriter garde ensemble vos recherches, brouillons et décisions en Markdown simple, sur votre ordinateur. Reliez un assistant IA et les outils que vous utilisez déjà pour transformer ces documents en travaux publiés, en mises en page modifiables ou en prototypes fonctionnels.

[Télécharger OpenWriter](https://github.com/achilleterzo/OpenWriter/releases) · [Lancer depuis les sources](#pour-commencer) · [Documentation](#documentation)

## Écrire

Un projet commence souvent par quelques lignes sur ce que vous avez en tête. Au fil du travail, ces lignes deviennent une collection de sources, de brouillons, de spécifications et de décisions. OpenWriter vous laisse les modifier visuellement ou travailler directement en Markdown.

Gardez le raisonnement à côté du résultat. Si vous supprimez un chapitre, changez une mise en page ou révisez une spécification, une courte note expliquant pourquoi vous évite de revenir sur la même question des mois plus tard. Vous pouvez reprendre le travail dans une autre session, avec un autre modèle ou dans n'importe quel éditeur qui lit le Markdown.

## Relier

Trouvez un passage par ses mots ou par son sens. C'est vous qui décidez quels projets partagent leur connaissance, de sorte qu'un article peut puiser dans une archive de recherche et qu'une suite peut renvoyer à un volume précédent.

Donnez un rôle à l'assistant par les instructions du projet. Pour un projet éditorial, vous pourriez écrire ceci dans votre fichier de contexte.

> Tiens le rôle de mon éditeur. Vérifie les affirmations factuelles par rapport aux sources de ce projet. Signale tout ce que tu ne peux pas vérifier. Laisse les citations directes intactes et propose des coupes là où je me répète.

Vous pouvez aussi relier des applications par le Model Context Protocol (MCP). Les outils et les permissions qu'apporte une connexion déterminent ce que l'assistant peut faire en dehors d'OpenWriter.

## Créer

### Tenir un blog, de la recherche à la publication

Gardez un calendrier éditorial, une charte de style et un dossier de sources à côté de vos brouillons. Enregistrez des pages web pour la recherche hors ligne, puis demandez à l'assistant de vérifier un nouvel article par rapport à vos notes et de trouver les billets liés qui méritent un lien.

Avec une connexion MCP compatible avec votre plateforme de publication, vous pouvez envoyer l'article au CMS en brouillon, revoir l'aperçu et le publier directement depuis OpenWriter. La prochaine fois que vous revenez sur le sujet, les sources et les décisions éditoriales sont toujours dans votre projet.

### Transformer un portfolio en brief de conception et en mises en page modifiables

Dans une refonte de portfolio sur laquelle nous avons travaillé, l'artiste vendait des tableaux sur demande de devis. Nous avons demandé à l'assistant d'explorer le site existant, de lire la biographie de l'artiste et de documenter comment les visiteurs découvraient une œuvre et en demandaient un devis. Les outils de navigation peuvent capturer une page entière ou un seul élément comme référence visuelle.

Nous avons gardé les constats dans un fichier Markdown et la direction de conception dans un autre. Avec OpenPencil relié par MCP, l'assistant a produit des mises en page modifiables pour ordinateur et mobile, dont un catalogue et une page d'œuvre. Faut-il afficher les prix est resté une question ouverte pour l'artiste.

Une première mise en page répétait l'année et les dimensions de chaque tableau à trois endroits. Nous les avons réunies dans un seul tableau et noté la raison dans les notes de conception. Celui qui construira le site peut désormais voir pourquoi ce tableau est là.

### Coordonner un appareil, son interface et son micrologiciel

Imaginez concevoir un appareil ESP32 avec un écran tactile. La spécification de l'écran donne au designer une taille de toile, à l'ingénieur électronique un connecteur et une affectation des broches à vérifier, et au développeur du micrologiciel une résolution et un format de couleur à prendre en charge.

Avec les bonnes intégrations, vous pourriez utiliser OpenPencil pour l'interface, un outil de conception de PCB pour l'électronique et un agent de programmation pour l'implémentation en LVGL. Si l'écran passe de 320 × 240 à 480 × 320, demandez à l'assistant de tracer l'impact dans les documents et de préparer une liste de contrôle pour chaque discipline.

## Comment les agents travaillent ensemble

OpenWriter peut être à la fois client MCP et serveur MCP.


| Connexion                                                | Ce qu'elle vous permet de faire                                                                                                                                                   |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenWriter se connecte à un serveur MCP externe          | Donne à l'assistant intégré les outils d'une autre application, comme OpenPencil, pour travailler sur une conception.                                                             |
| Un agent externe se connecte au serveur MCP d'OpenWriter | Permet à Claude Code, Codex, OpenCode ou à un client d'IDE de chercher dans la connaissance du projet, de modifier des documents et de déléguer du travail à l'assistant intégré. |


Pour relier un agent externe, copiez la configuration depuis **Paramètres → Agents (MCP)** dans le client.

Par exemple, pendant qu'un agent de programmation implémente une fonctionnalité, il peut appeler `ask_agent` pour qu'OpenWriter rédige en parallèle le guide correspondant. La demande ouvre une conversation attribuée à l'agent appelant et utilise les instructions, les compétences et la mémoire du projet. L'appelant peut retrouver cette conversation avec `list_chats` et en vérifier les derniers messages avec `read_chat`.

Les deux agents peuvent utiliser `search_knowledge` pour retrouver les passages pertinents, y compris le contenu des autres projets que vous choisissez de partager. Un guide peut puiser dans la documentation du projet d'origine même quand ce projet est fermé. Vous pouvez relire les modifications dans l'éditeur et les accepter ou les refuser.

## Ce qu'il fait

**Écrire.** Édition de texte enrichi avec le Markdown comme format natif, vue source, rechercher et remplacer, notes et signets, historique des documents, import DOCX et PDF, export en DOCX, PDF ou en fichier Markdown autonome, et un lecteur de texte pour tout autre fichier texte. → [Documents et éditeur](docs/guide/documents-and-editor.md)

**Déléguer et relire.** Un assistant qui corrige, réécrit, résume et modifie, avec des actions rapides, des compétences d'écriture, la mémoire du projet et plusieurs fournisseurs d'IA (Ollama, Ollama Cloud, OpenRouter, Codex, Claude, Gemini). Les messages écrits pendant qu'il travaille attendent dans une file ou s'insèrent dans le travail en cours. Les actions rapides vous appartiennent, et un projet peut avoir les siennes, importées d'un coup depuis un autre projet. Chaque modification est appliquée sur place et marquée pour que vous l'acceptiez ou la refusiez. Vous pouvez aussi activer l'acceptation et l'enregistrement automatiques par projet. La température d'écriture et ce que l'assistant peut faire se règlent par projet, et un tour interrompu peut reprendre à sa dernière étape. → [L'assistant](docs/guide/assistant.md)

**Trouver.** Recherche par mots et par sens, dans un projet ou dans tous, avec un modèle qui tourne sur votre ordinateur et n'est téléchargé que si vous le demandez. Un interrupteur pour les mots entiers en fait une recherche exacte, quand vous cherchez un nom, une expression ou une citation tels quels. Si l'ordinateur a plus d'une carte graphique, vous choisissez celle qu'utilise la recherche par sens. Les pages web peuvent être enregistrées dans un projet et cherchées hors ligne. → [Connaissance](docs/guide/knowledge.md)

**Tout voir d'un coup.** La Home des projets est un réseau de tous vos projets, reliés quand leurs contenus sont proches par le sens, avec une recherche qui fonctionne comme celle d'un agent et des bulles qui s'allument aux couleurs du feu de signalisation selon la pertinence. → [Home des projets](docs/guide/projects-home.md)

**Organiser.** Des projets avec un explorateur de fichiers, des sous-projets, des documents liés et une icône propre. Les espaces de travail filtrent les projets que voient vous, l'assistant et les agents. → [Projets](docs/guide/projects.md) · [Espaces de travail](docs/guide/workspaces.md)

**Partager la connaissance de façon sélective.** Choisissez quels projets indexer et lesquels peuvent partager des passages avec d'autres projets. → [Agents externes (MCP)](docs/guide/external-agents.md)

**Intégrer.** Associations de fichiers et entrée de dossier du gestionnaire de fichiers, un navigateur intégré avec vue de lecture, plusieurs fenêtres sur des projets différents, des mises à jour quand vous le décidez. → [L'application et le système](docs/guide/system.md)

L'interface est disponible en anglais, italien, français, espagnol, allemand et portugais, avec des thèmes, des couleurs d'accent et une typographie que vous pouvez changer.

## Vie privée

Vous pouvez écrire, organiser des projets, prendre des notes et chercher par mot-clé sans compte et sans fournisseur d'IA. La recherche par sens tourne en local sur votre processeur ou sur un GPU que vous choisissez. Le paquet du modèle se télécharge sur demande, et l'index et les vecteurs restent sur votre ordinateur.

Choisissez un modèle Ollama local pour l'inférence locale. Quand vous utilisez un modèle distant, un agent externe ou un outil connecté, le contenu inclus dans ses requêtes peut quitter votre ordinateur. Réfléchissez à ce que contient une capture d'écran ou un extrait de document avant de le partager.

Le serveur MCP intégré est facultatif, écoute sur `127.0.0.1` et exige un jeton. Voir le [guide de confidentialité](docs/guide/privacy.md) pour les détails.

## Pour commencer

Construit avec Electron, React, Vite, Tailwind CSS et Tiptap.

OpenWriter fonctionne sous Windows (installeur), macOS (DMG) et Linux (AppImage, DEB). Les versions prêtes sont sur la [page des versions](https://github.com/achilleterzo/OpenWriter/releases) ; le compiler soi-même demande les étapes ci-dessous.

Prérequis : Node.js 22 ou plus récent et npm. Lancez les commandes ci-dessous dans le dossier où vous avez cloné le dépôt, quel que soit son nom :

```bash
npm install
npm run dev
```

La commande de développement lance Vite et ouvre l'application Electron. Les modifications dans `src/` se rechargent seules. Les modifications dans `electron/` demandent de redémarrer la commande de développement. Les associations de fichiers et l'entrée de dossier ne sont pas enregistrées dans la version de développement. Installez une version compilée pour les essayer.

Les tests unitaires se lancent avec `npm run test:unit`. La commande `npm test` lance aussi la compilation de production. Quelques tests sémantiques tournent sur le vrai modèle et sont ignorés sauf si `OW_SEMANTIC_PACK` pointe vers un dossier de paquet installé.

Pour créer et lancer en local une compilation de production :

```bash
npm run build
npm start
```

## Documentation

- [Documentation technique](docs/README.md) : l'architecture, le stockage des projets, les outils de l'assistant, le flux de développement et le processus de publication, avec une page de référence pour chaque fichier source.
- Les guides des fonctionnalités, une page par domaine : [documents et éditeur](docs/guide/documents-and-editor.md), [l'assistant](docs/guide/assistant.md), [agents externes (MCP)](docs/guide/external-agents.md), [projets](docs/guide/projects.md), [Home des projets](docs/guide/projects-home.md), [espaces de travail](docs/guide/workspaces.md), [connaissance](docs/guide/knowledge.md), [l'application et le système](docs/guide/system.md), [confidentialité](docs/guide/privacy.md).
- [Notes de conception](docs/design/workspaces.md) : les décisions prises avant de construire.

Toute la documentation du projet dans `docs/` a été produite avec OpenWriter lui-même, à l'aide de son éditeur et de son assistant IA.

## Compiler et publier

```bash
npm run dist:desktop  # Windows
npm run dist:mac      # macOS
npm run dist:linux    # Linux
```

Pousser une étiquette `v*`, ou lancer à la main le workflow `Build Desktop App`, exécute le lint et les tests, compile les paquets pour Windows, Linux et macOS et les publie comme ressources de la version GitHub. Les étapes sont dans la [documentation technique](docs/README.md#releases).

## Contribuer

Les signalements et les pull request sont bienvenus. Voir [CONTRIBUTING.md](CONTRIBUTING.md) pour la structure du projet, les conventions de code, les exigences de documentation et les indications pour signaler un bug.

Avant d'ouvrir une pull request, lancez :

```bash
npm run lint
npm test
```

Gardez les modifications circonscrites et incluez une description claire du comportement visible pour l'utilisateur qu'elles changent.

## Licence

OpenWriter est publié sous licence MIT. Voir [LICENSE](LICENSE) pour les termes complets.

## Soutenir

Si vous trouvez ce projet utile et souhaitez soutenir son développement :

[![Offrez-moi un café](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/achilleterb)

