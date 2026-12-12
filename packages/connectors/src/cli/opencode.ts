// OpenCode (`opencode run --format json`) : un événement JSON par ligne, chacun portant l'identifiant de session
// (`sessionID`), ce qui permet la reprise native (`--session <id>`). Format relevé sur OpenCode 1.19 (code de
// `run` et exécutions réelles) : `step_start`, `text`, `reasoning`, `tool_use`, `step_finish`, `error`.
// Une session en erreur ou introuvable termine avec le code 1.
import { stripAnsi } from "./generic.ts";
import type { OutputNormalizer } from "./run-cli.ts";

/** Identifiant de session OpenCode (`ses_…`), seul format accepté pour la reprise. */
const SESSION_ID = /^ses_[A-Za-z0-9]{8,64}$/;

export function createOpenCodeNormalizer(): OutputNormalizer {
  let nativeSessionId: string | undefined;
  let started = false;
  const errors: string[] = [];
  const lastErr: string[] = [];
  const start = (seq: Parameters<OutputNormalizer["onStdout"]>[1]) => {
    if (started) return;
    started = true;
    seq.emit({ kind: "started", ...(nativeSessionId && { nativeSessionId }) });
  };
  return {
    onStdout(line, seq) {
      if (seq.terminal || !line.trim()) return;
      let ev: { type?: unknown; sessionID?: unknown; part?: Record<string, any>; error?: Record<string, any> };
      try {
        ev = JSON.parse(line) as typeof ev;
      } catch {
        // Ligne hors JSON (avertissement d'une extension…) : gardée comme sortie texte.
        start(seq);
        seq.emit({ kind: "output", text: stripAnsi(line), channel: "stdout" });
        return;
      }
      if (typeof ev.sessionID === "string" && SESSION_ID.test(ev.sessionID)) nativeSessionId ??= ev.sessionID;
      start(seq);
      const part = ev.part ?? {};
      switch (ev.type) {
        case "text":
          if (typeof part.text === "string" && part.text.trim())
            seq.emit({ kind: "output", text: part.text, channel: "message" });
          return;
        case "tool_use":
          if (typeof part.tool === "string")
            seq.emit({
              kind: "tool-request",
              tool: part.tool.slice(0, 200),
              payloadRef: `opencode-tool:${String(part.id ?? "unknown").slice(0, 100)}`,
            });
          return;
        case "step_finish": {
          const tokens = part.tokens as { input?: unknown; output?: unknown } | undefined;
          const input = Number(tokens?.input);
          const output = Number(tokens?.output);
          if (Number.isInteger(input) && Number.isInteger(output) && input >= 0 && output >= 0)
            seq.emit({ kind: "usage", source: "reported", inputTokens: input, outputTokens: output });
          return;
        }
        case "error": {
          const e = ev.error ?? {};
          const msg = typeof e.data?.message === "string" ? e.data.message : String(e.name ?? "erreur");
          errors.push(msg.slice(0, 300));
          return;
        }
        default:
          // step_start, reasoning : rien à afficher dans le fil.
          return;
      }
    },
    onStderr(line, seq) {
      const clean = stripAnsi(line).trim();
      if (!clean) return;
      lastErr.push(clean);
      if (lastErr.length > 3) lastErr.shift();
      start(seq);
      seq.emit({ kind: "output", text: clean, channel: "stderr" });
    },
    finish(exit, seq) {
      start(seq);
      if (exit.exitCode === 0 && errors.length === 0) {
        seq.emit({ kind: "completed", resultRef: "stdout", ...(nativeSessionId && { nativeSessionId }) });
        return;
      }
      const why = [...errors, ...lastErr].join(" | ").slice(0, 600);
      seq.fail("cli_reported_error", `CLI exited with ${exit.exitCode ?? exit.signal}${why ? ` : ${why}` : ""}`);
    },
  };
}
