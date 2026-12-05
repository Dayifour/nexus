// Identité visuelle des agents (Orchestre, sessions) : nom lisible, spécialité, tuile neutre à monogramme avec halo
// d'activité. Aucune couleur par fournisseur : le nom identifie l'agent.
import { Network, User } from "lucide-react";
import { AGENT_CATALOG } from "../../shared/agent-catalog.ts";
import type { TKey } from "../i18n/index.ts";
import { cx } from "./primitives.tsx";

export type AgentFamily =
  | "claude"
  | "codex"
  | "gemini"
  | "qwen"
  | "opencode"
  | "hermes"
  | "deepseek"
  | "lead"
  | "user"
  | "other";

const NAMES: Record<string, string> = {
  "claude-cli": "Claude Code",
  "codex-cli": "Codex CLI",
  "gemini-cli": "Gemini CLI",
  "qwen-cli": "Qwen Code",
  "opencode-cli": "OpenCode",
  "hermes-cli": "Hermes",
  "deepseek-api": "DeepSeek",
};

/** Spécialité affichée dans le dialogue « Nouvel orchestre » (clé i18n). */
export const SPECIALTY: Record<string, TKey> = {
  "claude-cli": "orch.spec.claude",
  "codex-cli": "orch.spec.codex",
  "gemini-cli": "orch.spec.gemini",
  "qwen-cli": "orch.spec.qwen",
  "opencode-cli": "orch.spec.opencode",
  "hermes-cli": "orch.spec.hermes",
};

export const agentName = (connectorId: string) => NAMES[connectorId] ?? connectorId;

/** Commande à lancer une fois dans un terminal pour connecter l'agent (source unique : le catalogue des agents). */
export const agentLoginCommand = (connectorId: string) =>
  AGENT_CATALOG.find((a) => a.connectorId === connectorId)?.login ?? connectorId.replace(/-cli$/, "");

/** Famille d'un agent à partir de son identifiant de connecteur ou d'un rôle affiché (« Codex CLI », « Vous »…). */
export function familyOf(idOrRole: string | undefined, lead = false): AgentFamily {
  if (lead) return "lead";
  const s = (idOrRole ?? "").toLowerCase();
  if (!s) return "other";
  if (/chef|lead|orchestr|conductor/.test(s)) return "lead";
  if (s === "vous" || s === "you" || s === "user") return "user";
  for (const f of ["claude", "codex", "gemini", "qwen", "opencode", "hermes", "deepseek"] as const)
    if (s.includes(f)) return f;
  return "other";
}

/** Monogrammes distincts par fournisseur (Claude Code et Codex CLI ne doivent pas tous deux afficher « CC »). */
const MONOGRAM: Partial<Record<AgentFamily, string>> = {
  claude: "Cl",
  codex: "Cx",
  gemini: "Ge",
  qwen: "Qw",
  opencode: "Oc",
  hermes: "He",
  deepseek: "Ds",
};

function initials(label: string): string {
  const words = label
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase();
}

export function AgentAvatar({
  label,
  family,
  size = 28,
  state,
  title,
  lead,
}: {
  label: string;
  family: AgentFamily;
  size?: number;
  /** Chef d'orchestre : pastille en badge. */
  lead?: boolean;
  /** Halo : travaille (animé), en attente, erreur. */
  state?: "working" | "waiting" | "error" | "done";
  title?: string;
}) {
  return (
    <span
      className={cx("agent-avatar", `agent-${family}`, state && `is-${state}`)}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      title={title ?? label}
      aria-hidden
    >
      {family === "lead" ? (
        <Network size={Math.round(size * 0.5)} />
      ) : family === "user" ? (
        <User size={Math.round(size * 0.5)} />
      ) : (
        (MONOGRAM[family] ?? initials(label))
      )}
      {lead && family !== "lead" && (
        <span className="agent-crown">
          <Network size={Math.max(8, Math.round(size * 0.32))} />
        </span>
      )}
    </span>
  );
}
