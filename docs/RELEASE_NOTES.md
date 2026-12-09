# Notes de version — Nexus AI 0.3.0 (préversion)

_English version below._

## Nouveautés de la 0.3.0

- **Identité visuelle sobre** : nouveau logo, interface neutre où la couleur ne marque que l'état, icônes de fichiers
  Material, accueil façon IDE (actions, projets récents, agents détectés et leur connexion).
- **Conversation des agents du terminal** : les sessions interactives s'affichent aussi en fil de conversation, avec un
  rendu Markdown sûr (le HTML n'est jamais interprété).
- **Orchestre plus fiable** :
  - une tâche annulée par l'arrêt reprend sa session à la relance (reprise native, ou contexte reconstruit depuis le
    journal) au lieu de repartir de zéro ;
  - une question posée au chef est abandonnée quand l'agent n'attend plus la réponse (le chef ne travaille pas pour rien) ;
  - messagerie de l'équipe indisponible : l'utilisateur en est informé ; consignes dans la langue choisie.
- **Reprise native des sessions** : OpenCode (flux JSON, `--session <id>`, vérifié en réel) ; Gemini reprend sa session
  exacte au lieu de « la plus récente ».
- **DeepSeek** comme fournisseur d'API (compatible OpenAI).
- **Windows** : les CLI installées par npm (`.cmd`) se lancent sans shell (commande réelle lue dans le lanceur) ;
  installeur Squirrel réparé (`7z.exe` manquant, cause de l'échec de la 0.2.1) ; fins de ligne LF forcées.
- **macOS** : le thème « Système » suit l'apparence du système ; suite de tests unitaires passante.
- **Sécurité** : liste blanche des URL externes ouvertes depuis l'application ; avertissement explicite du mode Autonome
  (aucune isolation).
- **Retraits** : plan de déploiement, dictée vocale et diagrammes inachevés ne font plus partie de l'application.
- **CI** : tests portables et E2E de sécurité exécutés aussi sous Windows et macOS.

**Statut : préversion, Linux vérifié.** Windows et macOS sont construits et testés en CI (sous-ensemble portable et E2E de
sécurité), mais pas encore utilisés sur de vraies machines.

## Principe

Les CLI des agents (Claude Code, Codex, Gemini CLI, Qwen Code, OpenCode, Hermes) codent avec leurs propres outils. Nexus
ne les remplace pas : il les lance, les isole, les orchestre, relaie leurs messages, relit et intègre leurs résultats.

## Contenu

- **Sessions** : un agent, une consigne, dans son vrai terminal (PTY interactif) ou en conversation. Trois modes : _Avec
  validation_ (défaut, copie Git puis relecture du diff), _Autonome_ (directement dans le projet), _Autonome en sandbox_
  (opt-in, Linux). Composer : Entrée envoie, messages mis en file pendant que l'agent travaille.
- **Diffusion** d'une même consigne à 2–6 agents, chacun dans sa copie, pour comparer.
- **Orchestre** : un chef d'orchestre en lecture seule planifie un DAG ; tâches parallèles dans une copie commune isolée ;
  bus MCP `nexus` (`team_status`, `send_message`, `read_messages`, `ask_lead`) ; revue par le chef ; intégration confirmée ;
  arrêt par orchestre ; reprise après arrêt ou redémarrage.
- **Espace de travail IDE** : explorateur, Monaco, terminaux PTY, palette, raccourcis façon VS Code, Git, PR via `gh`.
- **Consommation**, thèmes clair/sombre/système, interface en français et en anglais (langue du système au premier
  lancement), accueil avec les commandes d'installation et de connexion des agents.

## Agents

- Vérifiés en réel : **Claude Code, Codex CLI, OpenCode, Hermes** (bus de l'équipe compris).
- **Gemini CLI et Qwen Code** : adaptateurs vérifiés contre le code des paquets installés (0.63 / 0.25.1), jamais lancés
  en réel (connexion requise).
- API OpenAI / Anthropic / Google / OpenRouter / DeepSeek : conversation seulement, non vérifiées avec de vraies clés.

## Sécurité

- Renderer sans Node, CSP stricte en production, IPC validé par Zod, pas de `shell: true`, URL externes en liste blanche.
- Frontière de processus : Linux PID namespace + mort du parent ; macOS groupe de processus ; Windows arbre `taskkill`.
- Sandbox Linux : bwrap, seccomp, cgroups v2, proxy réseau limité au fournisseur, métadonnées Git en lecture seule.
- Bus de l'équipe : socket Unix privée / tube nommé Windows, jeton par tâche.

## Limites connues

- Windows / macOS : pas de sandbox (mode refusé), non utilisés sur de vraies machines, macOS non signé.
- `.rpm` construit, non testé. PR GitHub vérifiées seulement contre un `gh` simulé.
- Messagerie entre agents indisponible pour les agents en sandbox.
- Chemins réservés aux tâches de l'orchestre : conflits empêchés à la planification, écriture hors zone pas encore bloquée.

---

# Release notes — Nexus AI 0.3.0 (preview)

**New in 0.3.0.**

- **Sober visual identity**: new logo, neutral UI where colour only marks state, Material file icons, IDE-style welcome
  screen (actions, recent projects, detected agents and their login state).
- **Conversation view for terminal agents**, with safe Markdown rendering (HTML is never interpreted).
- **More reliable Orchestra**:
  - a task cancelled by a stop resumes its session when the Orchestra is restarted (native resume, or context rebuilt
    from the journal) instead of starting over;
  - a question to the conductor is dropped when the agent stops waiting;
  - the user is told when team messaging is unavailable; prompts follow the chosen language.
- **Native session resume**: OpenCode (JSON stream, `--session <id>`, verified for real); Gemini resumes its exact session
  instead of "latest".
- **DeepSeek** API provider (OpenAI-compatible).
- **Windows**: npm-installed CLIs (`.cmd`) launch without a shell (the real command is read from the shim); Squirrel
  installer fixed (missing `7z.exe`, which broke 0.2.1); LF line endings enforced.
- **macOS**: the System theme follows the OS appearance; unit suite passes.
- **Security**: allow-list for external URLs; explicit warning that Autonomous mode has no isolation.
- **Removed**: deployment planner, voice dictation and unfinished diagrams.
- **CI**: portable tests and security E2E also run on Windows and macOS.

**Status: preview, Linux verified.** Windows and macOS are built and tested in CI (portable subset and security E2E) but
not yet used on real machines.

**Principle.** The agent CLIs do the coding with their own tools; Nexus launches, isolates, orchestrates, relays, reviews
and merges.

**What's in it.** Sessions in three modes (Supervised by default, Autonomous, Sandboxed opt-in on Linux), real PTY
terminals, composer with Enter-to-send and queued messages; broadcast to 2–6 agents; Orchestra (read-only conductor, DAG,
parallel tasks in a shared isolated copy, MCP team bus, reviews, confirmed merge, per-mission stop, resume); IDE
workspace (explorer, Monaco, terminals, Git, PRs via `gh`); usage view; light/dark/system themes; French/English.

**Agents.** Verified for real: Claude Code, Codex CLI, OpenCode, Hermes (team bus included). Gemini CLI and Qwen Code:
adapters checked against the installed packages' code, never run for real. API connectors are chat-only and unverified
with real keys.

**Known limits.** No sandbox on Windows/macOS and no real-machine use yet; macOS unsigned; `.rpm` untested; GitHub PRs
verified only against a fake `gh`; no team bus for sandboxed agents; out-of-path writes by Orchestra tasks not blocked yet.
