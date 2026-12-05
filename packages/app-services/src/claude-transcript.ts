// Conversation d'une session Claude Code lancée en terminal, relue dans le journal JSONL que Claude écrit lui-même
// (`<config>/projects/<dossier encodé>/<identifiant de session>.jsonl`). Nexus lance Claude avec
// `--session-id <tâche>` : le fichier porte donc l'identifiant de la tâche, sans dépendre de l'encodage du dossier.
// Lecture incrémentale (seuls les octets ajoutés sont analysés), bornée en taille et en nombre d'éléments.
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync } from "node:fs";
import { join } from "node:path";

export type ConversationItem = { role: "user" | "assistant" | "tool"; text: string; tool?: string };

/** Au-delà, seule la fin du journal est lue à la première ouverture. */
const READ_MAX = 8 * 1024 * 1024;
const ITEMS_MAX = 2000;
const TEXT_MAX = 20_000;

const clip = (s: string, n = TEXT_MAX) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Messages techniques injectés par Claude (commandes locales, rappels système) : jamais affichés comme dialogue. */
const TECHNICAL =
  /^\s*<(command-name|command-message|command-args|local-command-stdout|local-command-stderr|system-reminder|user-prompt-submit-hook)>/;

/** Cible lisible d'un appel d'outil (fichier, commande, motif…), jamais le contenu écrit. */
function toolTarget(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const i = input as Record<string, unknown>;
  for (const k of [
    "file_path",
    "notebook_path",
    "path",
    "command",
    "pattern",
    "url",
    "query",
    "description",
    "prompt",
  ]) {
    const v = i[k];
    if (typeof v === "string" && v.trim()) return clip(v.trim().replace(/\s+/g, " "), 300);
  }
  return "";
}

/** Traduit des lignes JSONL du journal Claude en éléments de conversation (fonction pure, testée sur fixtures). */
export function parseClaudeTranscript(lines: Iterable<string>): ConversationItem[] {
  const out: ConversationItem[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    let msg: Record<string, any>;
    try {
      msg = JSON.parse(line);
    } catch {
      continue; // ligne en cours d'écriture ou illisible
    }
    // Sous-agents (sidechain) et messages méta : hors du dialogue principal.
    if (!msg || typeof msg !== "object" || msg.isSidechain === true || msg.isMeta === true) continue;
    const content = msg.message?.content;
    if (msg.type === "user") {
      if (typeof content === "string") {
        if (!TECHNICAL.test(content) && content.trim()) out.push({ role: "user", text: clip(content.trim()) });
      } else if (Array.isArray(content)) {
        for (const b of content as Array<Record<string, any>>) {
          if (b?.type === "text" && typeof b.text === "string" && b.text.trim() && !TECHNICAL.test(b.text))
            out.push({ role: "user", text: clip(b.text.trim()) });
        }
      }
    } else if (msg.type === "assistant" && Array.isArray(content)) {
      for (const b of content as Array<Record<string, any>>) {
        if (b?.type === "text" && typeof b.text === "string" && b.text.trim())
          out.push({ role: "assistant", text: clip(b.text.trim()) });
        else if (b?.type === "tool_use" && typeof b.name === "string")
          out.push({ role: "tool", tool: b.name.slice(0, 200), text: toolTarget(b.input) });
      }
    }
  }
  return out;
}

/** Journal de la session `sessionId` dans le dossier de configuration de Claude, ou undefined. */
export function findClaudeTranscript(configDir: string, sessionId: string): string | undefined {
  if (!/^[A-Za-z0-9-]{1,100}$/.test(sessionId)) return undefined;
  const root = join(configDir, "projects");
  let dirs: string[];
  try {
    dirs = readdirSync(root);
  } catch {
    return undefined;
  }
  for (const d of dirs) {
    const p = join(root, d, `${sessionId}.jsonl`);
    if (existsSync(p)) return p;
  }
  return undefined;
}

type Cached = { path: string; offset: number; items: ConversationItem[]; truncated: boolean };

/** Lecteur incrémental : l'appel répété (pendant que l'agent travaille) n'analyse que la fin ajoutée au journal. */
export class ClaudeTranscripts {
  readonly #cache = new Map<string, Cached>();

  read(configDir: string, sessionId: string): { items: ConversationItem[]; truncated: boolean } {
    let c = this.#cache.get(sessionId);
    if (!c) {
      const path = findClaudeTranscript(configDir, sessionId);
      if (!path) return { items: [], truncated: false };
      c = { path, offset: 0, items: [], truncated: false };
      this.#cache.set(sessionId, c);
    }
    let fd: number;
    try {
      fd = openSync(c.path, "r");
    } catch {
      this.#cache.delete(sessionId);
      return { items: [], truncated: false };
    }
    try {
      const size = fstatSync(fd).size;
      if (size < c.offset) Object.assign(c, { offset: 0, items: [], truncated: false }); // réécrit
      if (size > c.offset) {
        let start = c.offset;
        // Première lecture d'un journal très long : seule la fin est lue, sa première ligne est partielle.
        const partialFirst = start === 0 && size > READ_MAX;
        if (partialFirst) {
          start = size - READ_MAX;
          c.truncated = true;
        }
        const buf = Buffer.alloc(size - start);
        let off = 0;
        while (off < buf.length) {
          const n = readSync(fd, buf, off, buf.length - off, start + off);
          if (n === 0) break;
          off += n;
        }
        // Seules les lignes complètes sont lues : la dernière, en cours d'écriture, le sera au prochain appel (le
        // curseur s'arrête après le dernier saut de ligne, jamais au milieu d'un caractère UTF-8).
        const end = buf.subarray(0, off).lastIndexOf(0x0a);
        if (end === -1) return { items: c.items, truncated: c.truncated };
        c.offset = start + end + 1;
        let text = buf.subarray(0, end).toString("utf8");
        if (partialFirst) text = text.slice(text.indexOf("\n") + 1);
        const lines = text.split("\n");
        c.items.push(...parseClaudeTranscript(lines));
        if (c.items.length > ITEMS_MAX) {
          c.items.splice(0, c.items.length - ITEMS_MAX);
          c.truncated = true;
        }
      }
      return { items: c.items, truncated: c.truncated };
    } finally {
      closeSync(fd);
    }
  }
}
