// Conversation d'une session lancée en terminal (Claude Code), relue dans le journal du CLI : relecture régulière
// tant que l'agent tourne, une seule lecture ensuite. Les blocs inchangés gardent leur identité (aucun re-rendu).
import { useEffect, useMemo, useRef, useState } from "react";
import type { IpcResponse } from "@nexus/contracts";
import { call } from "../../api.ts";
import type { Block } from "./blocks.ts";

type Conversation = IpcResponse<"tasks.conversation">;

const POLL_MS = 1500;

export function useAgentConversation(taskId: string, enabled: boolean, live: boolean): Conversation | undefined {
  const [conv, setConv] = useState<Conversation | undefined>();
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const load = () =>
      call("tasks.conversation", { taskId }).then(
        (c) => {
          if (stopped) return;
          // Rien de nouveau : aucun rendu.
          setConv((prev) =>
            prev &&
            prev.items.length === c.items.length &&
            prev.truncated === c.truncated &&
            prev.items.at(-1)?.text === c.items.at(-1)?.text
              ? prev
              : c,
          );
        },
        () => undefined, // lecture impossible : le terminal reste la vue de référence
      );
    void load();
    if (!live) return () => void (stopped = true);
    const timer = setInterval(() => void load(), POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [taskId, enabled, live]);
  return enabled ? conv : undefined;
}

/**
 * Blocs du fil pour la conversation lue. `skipPrompt` : la consigne de départ, déjà affichée en tête du fil, n'est
 * pas répétée.
 */
export function useConversationBlocks(conv: Conversation | undefined, skipPrompt: string | undefined): Block[] {
  const cache = useRef(new Map<string, Block>());
  return useMemo(() => {
    if (!conv) return [];
    const out: Block[] = [];
    const next = new Map<string, Block>();
    let skipped = false;
    conv.items.forEach((item, i) => {
      if (!skipped && item.role === "user" && skipPrompt !== undefined && item.text === skipPrompt.trim()) {
        skipped = true;
        return;
      }
      const key = `c-${i}-${item.role}`;
      const prev = cache.current.get(key);
      const fresh: Block =
        item.role === "user"
          ? { kind: "user", key, text: item.text }
          : item.role === "assistant"
            ? { kind: "text", key, channel: "message", text: item.text }
            : { kind: "tool-call", key, tool: item.tool ?? "?", target: item.text };
      const same =
        prev &&
        prev.kind === fresh.kind &&
        ("text" in prev ? prev.text : prev.kind === "tool-call" ? prev.target : "") ===
          ("text" in fresh ? fresh.text : fresh.kind === "tool-call" ? fresh.target : "");
      const b = same ? prev : fresh;
      next.set(key, b);
      out.push(b);
    });
    cache.current = next;
    return out;
  }, [conv, skipPrompt]);
}
