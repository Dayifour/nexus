// Sessions d'agent INTERACTIVES : la vraie interface (TUI) du CLI tourne dans un terminal PTY et l'utilisateur y tape
// directement. En mode « Autonome en sandbox », le terminal entier tourne dans la sandbox.
// L'état de l'agent vient de ses hooks (Claude : UserPromptSubmit, Notification, Stop… ; Hermes : pre_llm_call,
// pre_approval_request, on_session_end…), écrits dans un fichier que Nexus surveille : on ne devine jamais l'état à
// partir du texte affiché.
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IpcPushEvent, PermissionMode } from "@nexus/contracts";
import { ClaudeTranscripts, findClaudeTranscript, type ConversationItem } from "./claude-transcript.ts";
import { hermesScope, hermesUserHasHooks, hermesUserHome } from "@nexus/connectors";
import { wrapInKillBoundary } from "@nexus/process-supervisor";
import { SYSTEM } from "@nexus/core";
import type { NexusCore } from "@nexus/core";
import { sandboxUsable, type SandboxCapabilities } from "@nexus/sandbox";
import { prepareInteractiveSandbox } from "./sandbox-run.ts";
import type { SettingsStore } from "./settings.ts";
import type { TerminalManager } from "./terminals.ts";

export type AgentStatus = "starting" | "working" | "idle" | "needs_input" | "done" | "error";
const STATUSES: readonly AgentStatus[] = ["working", "idle", "needs_input"];

/** Arguments de la TUI de chaque CLI connu. `sessionId` permet la reprise (Claude : identifiant = tâche). */
export function interactiveArgs(
  connectorId: string,
  mode: PermissionMode,
  o: {
    prompt?: string;
    sessionId: string;
    resume: boolean;
    settingsPath?: string;
    /** Identifiant natif connu (run précédent) : la reprise vise CETTE conversation, pas « la dernière » du dossier. */
    nativeId?: string;
  },
): string[] {
  const free = mode === "autonomous" || mode === "sandbox-auto";
  switch (connectorId) {
    case "claude-cli":
      return [
        ...(o.resume ? ["--resume", o.sessionId] : ["--session-id", o.sessionId]),
        "--permission-mode",
        free ? "bypassPermissions" : "default",
        ...(o.settingsPath ? ["--settings", o.settingsPath] : []),
        ...(o.prompt ? [o.prompt] : []),
      ];
    case "codex-cli":
      return [
        ...(o.resume ? ["resume", o.nativeId ?? "--last"] : []),
        ...(mode === "sandbox-auto"
          ? ["--dangerously-bypass-approvals-and-sandbox"]
          : mode === "autonomous"
            ? ["--sandbox", "danger-full-access", "--ask-for-approval", "never"]
            : []),
        ...(o.prompt && !o.resume ? [o.prompt] : []),
      ];
    // Identifiant de session fixé au lancement (`--session-id`, Gemini 0.63 et Qwen 0.25) : la reprise vise CETTE
    // session et non « la plus récente » (sessions parallèles). Gemini 0.63 accepte l'UUID complet dans `--resume`
    // (vérifié dans le paquet : `resolveSession` cherche d'abord l'UUID ; l'aide ne cite que « latest » et l'index).
    case "gemini-cli":
      return [
        "--skip-trust",
        ...(o.resume ? ["--resume", o.sessionId] : ["--session-id", o.sessionId]),
        ...(free ? ["--yolo"] : []),
        ...(o.prompt && !o.resume ? ["--prompt-interactive", o.prompt] : []),
      ];
    case "qwen-cli":
      return [
        ...(o.resume ? ["--resume", o.sessionId] : ["--session-id", o.sessionId]),
        ...(free ? ["--yolo"] : []),
        ...(o.prompt && !o.resume ? ["--prompt-interactive", o.prompt] : []),
      ];
    // Hermes : pas d'option de consigne initiale en mode interactif ; elle est tapée dans le terminal (voir `typedPrompt`).
    case "hermes-cli":
      return [
        ...(o.resume ? (o.nativeId ? ["--resume", o.nativeId] : ["--continue"]) : []),
        ...(free ? ["--yolo"] : []),
      ];
    // `--auto` (OpenCode 1.19) : approuve ce qui n'est pas explicitement refusé, seulement dans les modes autonomes.
    case "opencode-cli":
      return [
        ...(o.resume ? (o.nativeId ? ["--session", o.nativeId] : ["--continue"]) : []),
        ...(free ? ["--auto"] : []),
        ...(o.prompt && !o.resume ? ["--prompt", o.prompt] : []),
      ];
    // Autres CLI : un argument libre serait mal interprété ; consigne tapée dans le terminal.
    default:
      return [];
  }
}

/** Vrai si la consigne initiale doit être tapée dans la TUI (CLI sans option de consigne interactive). */
export function typedPrompt(connectorId: string): boolean {
  return !["claude-cli", "codex-cli", "gemini-cli", "qwen-cli", "opencode-cli"].includes(connectorId);
}

/** Réglages Claude injectés via `--settings` : chaque hook ajoute une ligne d'état au fichier surveillé. */
export function claudeHookSettings(): string {
  const cmd = (s: AgentStatus) => [{ hooks: [{ type: "command", command: `printf '${s}\\n' >> "$NEXUS_HOOK_FILE"` }] }];
  return JSON.stringify({
    hooks: {
      UserPromptSubmit: cmd("working"),
      PostToolUse: cmd("working"),
      Notification: cmd("needs_input"),
      Stop: cmd("idle"),
    },
  });
}

/** Réglages Qwen Code (format des hooks de Claude, vérifié dans le paquet 0.25.1). */
export function qwenHookSettings(base: Record<string, unknown> = {}): string {
  return JSON.stringify(mergeHooks(base, JSON.parse(claudeHookSettings()) as { hooks: HookMap }));
}

/**
 * Réglages Gemini CLI (événements vérifiés dans le paquet 0.63 : BeforeAgent, AfterTool, AfterAgent, Notification ;
 * tableaux d'un même événement concaténés entre niveaux de réglages, donc les hooks de l'utilisateur restent actifs).
 */
export function geminiHookSettings(base: Record<string, unknown> = {}): string {
  const cmd = (s: AgentStatus) => [{ hooks: [{ type: "command", command: `printf '${s}\\n' >> "$NEXUS_HOOK_FILE"` }] }];
  return JSON.stringify(
    mergeHooks(base, {
      hooks: {
        BeforeAgent: cmd("working"),
        AfterTool: cmd("working"),
        Notification: cmd("needs_input"),
        AfterAgent: cmd("idle"),
      },
    }),
  );
}

type HookMap = Record<string, unknown[]>;

/** Ajoute nos hooks à des réglages existants (réglages système de l'administrateur conservés). */
function mergeHooks(base: Record<string, unknown>, ours: { hooks: HookMap }): Record<string, unknown> {
  const prev = (typeof base.hooks === "object" && base.hooks !== null ? base.hooks : {}) as HookMap;
  const hooks: HookMap = { ...prev };
  for (const [event, list] of Object.entries(ours.hooks))
    hooks[event] = [...(Array.isArray(prev[event]) ? prev[event] : []), ...list];
  return { ...base, hooks };
}

/** Réglages système déjà en place (variable d'environnement ou chemin par défaut), lus sans jamais échouer. */
function readSystemSettings(path: string | undefined): Record<string, unknown> {
  if (!path || !existsSync(path)) return {};
  try {
    const v = JSON.parse(readFileSync(path, "utf8")) as unknown;
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Variable et chemin par défaut (Linux) des réglages système de Gemini CLI et de Qwen Code. */
const SYSTEM_SETTINGS: Record<string, { env: string; linux: string; darwin: string; win32: string }> = {
  "gemini-cli": {
    env: "GEMINI_CLI_SYSTEM_SETTINGS_PATH",
    linux: "/etc/gemini-cli/settings.json",
    darwin: "/Library/Application Support/GeminiCli/settings.json",
    win32: "C:\\ProgramData\\gemini-cli\\settings.json",
  },
  "qwen-cli": {
    env: "QWEN_CODE_SYSTEM_SETTINGS_PATH",
    linux: "/etc/qwen-code/settings.json",
    darwin: "/Library/Application Support/QwenCode/settings.json",
    win32: "C:\\ProgramData\\qwen-code\\settings.json",
  },
};

type Deps = {
  core: NexusCore;
  terminals: TerminalManager;
  settings: SettingsStore;
  sandbox: SandboxCapabilities;
  home: string;
  userEnv: () => Record<string, string>;
  pathEnv: string;
  push: (e: IpcPushEvent) => void;
  /** Dossier des enregistrements de terminal des sessions. */
  transcriptsDir: string;
};

/** Questions de confiance dans le dossier, telles qu'affichées par les TUI (espaces parfois supprimés par le rendu). */
// Codex : « Trust this folder? », première option « Trust and continue » → Entrée.
// Claude : « Quick safety check… », première option « No, exit » → flèche bas vers « Yes, I trust this folder » puis Entrée.
const TRUST_PROMPTS: Array<{ re: RegExp; keys: string[] }> = [
  { re: /Yes,?\s*I\s*trust\s*this\s*folder/i, keys: ["\x1b[B", "\r"] },
  { re: /Trust\s*this\s*folder\?/i, keys: ["\r"] },
];

/** Taille (octets UTF-8) au-delà de laquelle la consigne n'est plus passée en argument. */
const MAX_ARG_PROMPT = 24_000;

/** Au-delà, seule la fin de l'enregistrement est conservée. */
const TRANSCRIPT_MAX = 4 * 1024 * 1024;

export type InteractiveStart = {
  taskId: string;
  connectorId: string;
  binary: string;
  mode: PermissionMode;
  workspace: string;
  protectEnvFiles: boolean;
  prompt?: string;
  resume: boolean;
  /** Identifiant de session natif à reprendre (par défaut : l'identifiant de la tâche). */
  sessionId?: string;
  cols: number;
  rows: number;
};

export class InteractiveSessions {
  readonly #d: Deps;
  readonly #claude = new ClaudeTranscripts();
  readonly #byTask = new Map<string, { terminalId: string; status: AgentStatus }>();
  readonly #starting = new Set<string>();

  constructor(deps: Deps) {
    this.#d = deps;
  }

  /** Session interactive en cours pour cette tâche (terminal et dernier état). */
  get(taskId: string): { terminalId: string; status: AgentStatus } | undefined {
    return this.#byTask.get(taskId);
  }

  #status(taskId: string, status: AgentStatus): void {
    const s = this.#byTask.get(taskId);
    if (s) s.status = status;
    this.#d.push({ type: "agent-status", taskId, status });
  }

  /**
   * Conversation d'une session en terminal, lue dans le journal que le CLI écrit lui-même. Claude Code seulement :
   * les autres agents n'écrivent pas de journal rattachable à la tâche (le terminal reste leur vue).
   */
  conversation(
    taskId: string,
    connectorId: string,
  ): { supported: boolean; items: ConversationItem[]; truncated: boolean } {
    if (connectorId !== "claude-cli") return { supported: false, items: [], truncated: false };
    const env = this.#d.userEnv();
    const configDir = env.CLAUDE_CONFIG_DIR || join(this.#d.home, ".claude");
    // Nexus lance Claude avec `--session-id <tâche>` (reprise : `--resume <tâche>`).
    return { supported: true, ...this.#claude.read(configDir, taskId) };
  }

  /**
   * Tape un message dans la TUI d'un agent : le texte, puis Entrée séparément. Envoyés d'un seul bloc, certaines TUI
   * (Codex, Claude) le prennent pour un collage et Entrée devient un saut de ligne au lieu d'envoyer.
   */
  type(terminalId: string, text: string): void {
    try {
      this.#d.terminals.write(terminalId, text.replace(/\r?\n/g, " "));
    } catch {
      return; // terminal déjà fermé
    }
    setTimeout(() => {
      try {
        this.#d.terminals.write(terminalId, "\r");
      } catch {
        /* terminal fermé entre-temps */
      }
    }, 200);
  }

  #claudeTranscriptExists(sessionId: string): boolean {
    const env = this.#d.userEnv();
    return findClaudeTranscript(env.CLAUDE_CONFIG_DIR || join(this.#d.home, ".claude"), sessionId) !== undefined;
  }

  /** Arrêt d'urgence : ferme le terminal de chaque agent interactif ; renvoie les tâches concernées. */
  stopAll(): string[] {
    const ids = [...this.#byTask.keys()];
    for (const { terminalId } of this.#byTask.values()) this.#d.terminals.kill(terminalId);
    return ids;
  }

  async start(o: InteractiveStart): Promise<string> {
    // Réservation synchrone : un double clic ne peut pas ouvrir deux TUI pour la même tâche.
    if (this.#byTask.has(o.taskId) || this.#starting.has(o.taskId)) throw new Error("session_already_open");
    this.#starting.add(o.taskId);
    try {
      return await this.#start(o);
    } finally {
      this.#starting.delete(o.taskId);
    }
  }

  async #start(o: InteractiveStart): Promise<string> {
    const { core } = this.#d;
    // Transitions validées : (draft →) ready → queued → running.
    let status = (await core.missions.getTask(o.taskId)).status;
    if (status === "draft") {
      await core.missions.transition(o.taskId, "ready", SYSTEM);
      status = "ready";
    }
    // Reprise d'une session déjà terminée (mode autonome) : la conversation rouvre, l'état de la tâche ne change pas.
    const track = status !== "completed";
    if (["ready", "interrupted", "failed", "cancelled", "waiting_review"].includes(status)) {
      await core.missions.transition(o.taskId, "queued", SYSTEM, o.resume ? { reason: "resume" } : {});
    }
    if (track) {
      const attempt = (await core.missions.getTask(o.taskId)).attempt + 1;
      await core.missions.transition(o.taskId, "running", SYSTEM, { attempt });
    }

    const hookDir = mkdtempSync(join(tmpdir(), "nexus-hooks-"));
    const hookFile = join(hookDir, "status");
    writeFileSync(hookFile, "");
    let settingsPath: string | undefined;
    const extraEnv: Record<string, string> = { NEXUS_HOOK_FILE: hookFile };
    if (o.connectorId === "claude-cli") {
      settingsPath = join(hookDir, "settings.json");
      writeFileSync(settingsPath, claudeHookSettings());
    } else if (o.connectorId === "gemini-cli" || o.connectorId === "qwen-cli") {
      // Hooks d'état par le fichier de réglages SYSTÈME (seul niveau injectable sans toucher au HOME de l'utilisateur),
      // fusionné avec les réglages système existants.
      const sys = SYSTEM_SETTINGS[o.connectorId]!;
      const userEnv = this.#d.userEnv();
      const platform = process.platform === "darwin" ? "darwin" : process.platform === "win32" ? "win32" : "linux";
      const base = readSystemSettings(userEnv[sys.env] || sys[platform]);
      const path = join(hookDir, "system-settings.json");
      writeFileSync(path, o.connectorId === "gemini-cli" ? geminiHookSettings(base) : qwenHookSettings(base), {
        mode: 0o600,
      });
      extraEnv[sys.env] = path;
    } else if (o.connectorId === "hermes-cli") {
      // Hooks d'état par la portée gérée de Hermes, dans le dossier des hooks (visible dans la sandbox, supprimé à la fin).
      const userEnv = this.#d.userEnv();
      const scope = hermesScope({
        statusHooks: { autoAccept: !hermesUserHasHooks(hermesUserHome(this.#d.home, userEnv)) },
        baseDir: hookDir,
        home: this.#d.home,
        env: userEnv,
      });
      if (scope?.env.HERMES_MANAGED_DIR) Object.assign(extraEnv, scope.env);
    }
    // Consigne trop longue pour un argument (limite Linux de 128 Kio par argument, ~32 000 caractères pour toute la
    // ligne de commande sous Windows) : elle est tapée dans la TUI une fois prête.
    const sessionId = o.sessionId ?? o.taskId;
    // Reprise d'une conversation Claude jamais enregistrée (terminal fermé avant le premier message) : `--resume`
    // échouerait (« No conversation found ») ; une nouvelle conversation est ouverte sous le même identifiant.
    const resume = o.resume && !(o.connectorId === "claude-cli" && !this.#claudeTranscriptExists(sessionId));
    // Reprise avec un message : Claude le reçoit en argument ; les autres CLI n'en acceptent pas en reprise, il est
    // tapé dans la TUI une fois prête.
    const typed =
      Boolean(o.prompt) &&
      (resume
        ? o.connectorId !== "claude-cli"
        : typedPrompt(o.connectorId) || Buffer.byteLength(o.prompt ?? "", "utf8") > MAX_ARG_PROMPT);
    const args = interactiveArgs(o.connectorId, o.mode, {
      // « - » en tête : lu comme une option par l'analyseur d'arguments du CLI ; une espace devant l'évite.
      ...(o.prompt !== undefined && !typed && { prompt: o.prompt.startsWith("-") ? ` ${o.prompt}` : o.prompt }),
      sessionId,
      resume,
      ...(o.sessionId && resume && { nativeId: o.sessionId }),
      ...(settingsPath && { settingsPath }),
    });

    let command: { file: string; args: string[]; env: Record<string, string> };
    let cleanup = async () => {};
    try {
      if (o.mode === "sandbox-auto") {
        if (!sandboxUsable(this.#d.sandbox)) throw new Error("sandbox_unavailable");
        const sb = await prepareInteractiveSandbox(o.binary, args, o.workspace, {
          caps: this.#d.sandbox,
          connectorId: o.connectorId,
          home: this.#d.home,
          protectEnvFiles: o.protectEnvFiles,
          extraAllow: this.#d.settings.get().sandboxExtraAllow,
          extraWritable: [hookDir],
          pathEnv: this.#d.pathEnv,
          extraEnv,
          onDenied: (target, reason) => this.#d.push({ type: "sandbox-denied", taskId: o.taskId, target, reason }),
        });
        command = sb;
        cleanup = sb.cleanup;
      } else {
        // Frontière de processus (Linux) : fermer l'onglet ou arrêter l'agent tue aussi ses processus détachés.
        command = { ...wrapInKillBoundary(o.binary, args), env: { ...this.#d.userEnv(), ...extraEnv } };
      }
    } catch (e) {
      rmSync(hookDir, { recursive: true, force: true });
      if (track)
        await core.missions
          .transition(o.taskId, "failed", SYSTEM, { failureCode: "spawn_failed" })
          .catch(() => undefined);
      throw e;
    }

    // Lecture incrémentale du fichier de hooks.
    let offset = 0;
    // Hermes : hooks demandés, mais une interface sans hooks (TUI, portée gérée de l'administrateur) reste possible ;
    // l'activité du terminal sert d'indication jusqu'au premier hook reçu.
    let hooksSeen = false;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const poll = setInterval(() => {
      try {
        const size = statSync(hookFile).size;
        if (size <= offset) return;
        const fd = openSync(hookFile, "r");
        const buf = Buffer.alloc(Math.min(size - offset, 64 * 1024));
        readSync(fd, buf, 0, buf.length, offset);
        closeSync(fd);
        offset += buf.length;
        // Chaque changement d'état est relayé (même plusieurs entre deux lectures), sans doublons consécutifs.
        for (const line of buf.toString("utf8").split("\n")) {
          const s = line.trim() as AgentStatus;
          if (!STATUSES.includes(s)) continue;
          // Premier hook reçu : l'état vient désormais des hooks, plus de l'activité du terminal.
          hooksSeen = true;
          if (quiet) clearTimeout(quiet);
          if (this.#byTask.get(o.taskId)?.status !== s) this.#status(o.taskId, s);
        }
      } catch {
        /* fichier supprimé à la fin de la session */
      }
    }, 250);

    // Agents sans hooks (Codex, Gemini, OpenCode…) : état déduit de l'activité du terminal, jamais de son texte :
    // sortie en cours → « travaille », 4 s de silence → « en attente de vous ».
    const hooks = o.connectorId === "claude-cli";
    const onActivity = hooks
      ? undefined
      : () => {
          if (hooksSeen) return;
          if (this.#byTask.get(o.taskId)?.status !== "working") this.#status(o.taskId, "working");
          if (quiet) clearTimeout(quiet);
          quiet = setTimeout(() => this.#byTask.has(o.taskId) && !hooksSeen && this.#status(o.taskId, "idle"), 4000);
        };

    // Conversation conservée : la sortie du terminal est ajoutée au fichier de la session (relue plus tard).
    mkdirSync(this.#d.transcriptsDir, { recursive: true, mode: 0o700 });
    const transcript = join(this.#d.transcriptsDir, `${o.taskId}.log`);
    if (o.resume) appendFileSync(transcript, "\r\n\x1b[2m── reprise ──\x1b[0m\r\n", { mode: 0o600 });
    let buffered = "";
    const flushTranscript = () => {
      if (!buffered) return;
      // Disque plein, droits… : l'historique local est perdu, jamais l'application (une exception non rattrapée dans
      // un minuteur ferait quitter Nexus et tuerait tous les agents).
      try {
        appendFileSync(transcript, buffered, { mode: 0o600 });
        buffered = "";
        if (statSync(transcript).size > TRANSCRIPT_MAX * 1.25) {
          const all = readFileSync(transcript);
          writeFileSync(transcript, all.subarray(all.length - TRANSCRIPT_MAX), { mode: 0o600 });
        }
      } catch {
        buffered = buffered.slice(-TRANSCRIPT_MAX);
      }
    };
    const transcriptTimer = setInterval(flushTranscript, 1000);
    // Question « faire confiance à ce dossier ? » des TUI (Codex, Claude) : l'utilisateur a choisi de lancer cet agent
    // dans ce projet, Nexus y répond donc (Entrée = première option « faire confiance »). Aucune autre question
    // (permissions, mode sans confirmation…) n'est jamais répondue à sa place.
    let tail = "";
    let trusted = false;
    const onOutput = (d: string) => {
      buffered += d;
      if (trusted) return;
      // oxlint-disable-next-line no-control-regex -- codes de contrôle ANSI à retirer, voulu
      tail = (tail + d.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g, "")).slice(-4000);
      const prompt = TRUST_PROMPTS.find((p) => p.re.test(tail));
      if (prompt) {
        trusted = true;
        prompt.keys.forEach((k, i) =>
          setTimeout(
            () => {
              const live = this.#byTask.get(o.taskId);
              if (live) this.#d.terminals.write(live.terminalId, k);
            },
            400 + i * 300,
          ),
        );
      }
    };

    let exitTerminalId: string | undefined;
    const onExit = (code: number | null, signal?: number) => {
      clearInterval(transcriptTimer);
      flushTranscript();
      clearInterval(poll);
      if (quiet) clearTimeout(quiet);
      // Seulement si c'est bien ce terminal (une session relancée depuis ne doit pas être oubliée).
      if (this.#byTask.get(o.taskId)?.terminalId === exitTerminalId) this.#byTask.delete(o.taskId);
      void (async () => {
        await cleanup().catch(() => undefined);
        rmSync(hookDir, { recursive: true, force: true });
        // Tué par un signal (onglet fermé, arrêt) : interrompue, jamais « terminée ».
        const ok = code === 0 && !signal;
        this.#d.push({ type: "agent-status", taskId: o.taskId, status: ok ? "done" : "error" });
        if (!track) return;
        const to = signal ? "interrupted" : !ok ? "failed" : o.mode === "autonomous" ? "completed" : "waiting_review";
        await core.missions
          .transition(
            o.taskId,
            to,
            SYSTEM,
            signal ? { reason: "terminal_closed" } : ok ? {} : { failureCode: "cli_exit" },
          )
          .catch(() => undefined);
      })();
    };

    let terminalId: string;
    try {
      terminalId = this.#d.terminals.create(o.workspace, o.cols, o.rows, {
        ...command,
        onExit,
        onOutput,
        ...(onActivity && { onActivity }),
      }).terminalId;
      exitTerminalId = terminalId;
    } catch (e) {
      onExit(null);
      throw e;
    }
    this.#byTask.set(o.taskId, { terminalId, status: "starting" });
    // Consigne tapée dans la TUI une fois celle-ci prête (première sortie puis courte accalmie).
    if (o.prompt && typed) {
      const prompt = o.prompt.replace(/\r?\n/g, " ");
      setTimeout(() => this.type(terminalId, prompt), 2500);
    }
    this.#status(o.taskId, o.prompt ? "starting" : "idle");
    return terminalId;
  }
}
