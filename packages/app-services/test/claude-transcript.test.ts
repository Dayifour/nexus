// Conversation relue dans le journal JSONL de Claude Code (fixture assainie au format observé : types user/assistant,
// blocs text/tool_use/tool_result, messages méta et sous-agents) et lecture incrémentale pendant l'écriture.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClaudeTranscripts, findClaudeTranscript, parseClaudeTranscript } from "../src/claude-transcript.ts";

const line = (o: unknown) => JSON.stringify(o);
const SESSION = "11111111-2222-4333-8444-555555555555";

const FIXTURE = [
  line({ type: "summary", summary: "ignoré" }),
  line({ type: "user", message: { role: "user", content: "Ajoute un test pour add" } }),
  line({ type: "user", isMeta: true, message: { role: "user", content: "Caveat: méta, jamais affiché" } }),
  line({ type: "user", message: { role: "user", content: "<command-name>/clear</command-name>" } }),
  line({
    type: "assistant",
    message: {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "réflexion interne" },
        { type: "text", text: "Je lis le fichier." },
        { type: "tool_use", id: "toolu_fake", name: "Read", input: { file_path: "/tmp/projet/src/math.ts" } },
      ],
    },
  }),
  line({
    type: "user",
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_fake", content: "contenu" }] },
  }),
  line({
    type: "assistant",
    isSidechain: true,
    message: { role: "assistant", content: [{ type: "text", text: "sous-agent : hors du fil" }] },
  }),
  line({
    type: "assistant",
    message: {
      role: "assistant",
      content: [{ type: "tool_use", name: "Bash", input: { command: "pnpm   test\n--run" } }],
    },
  }),
  "{ ligne tronquée",
  line({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Test ajouté." }] } }),
];

test("journal Claude : dialogue, appels d'outils avec leur cible ; méta, commandes, sous-agents et réflexion exclus", () => {
  assert.deepEqual(parseClaudeTranscript(FIXTURE), [
    { role: "user", text: "Ajoute un test pour add" },
    { role: "assistant", text: "Je lis le fichier." },
    { role: "tool", tool: "Read", text: "/tmp/projet/src/math.ts" },
    { role: "tool", tool: "Bash", text: "pnpm test --run" },
    { role: "assistant", text: "Test ajouté." },
  ]);
});

test("journal Claude : retrouvé par identifiant de session, lu au fil de l'écriture (ligne partielle différée)", (t) => {
  const config = mkdtempSync(join(tmpdir(), "nexus-claude-cfg-"));
  t.after(() => rmSync(config, { recursive: true, force: true }));
  const dir = join(config, "projects", "-tmp-projet");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${SESSION}.jsonl`);
  assert.equal(findClaudeTranscript(config, SESSION), undefined);
  assert.equal(findClaudeTranscript(config, "../evasion"), undefined);

  writeFileSync(file, `${FIXTURE[1]}\n`);
  const reader = new ClaudeTranscripts();
  assert.equal(findClaudeTranscript(config, SESSION), file);
  assert.equal(reader.read(config, SESSION).items.length, 1);

  // Ligne en cours d'écriture (coupée au milieu d'un caractère accentué) : rien de plus tant qu'elle n'est pas finie.
  const next = Buffer.from(`${FIXTURE[9]}\n`, "utf8");
  const cut = next.indexOf(Buffer.from("é", "utf8")) + 1;
  appendFileSync(file, next.subarray(0, cut));
  assert.equal(reader.read(config, SESSION).items.length, 1);
  appendFileSync(file, next.subarray(cut));
  const r = reader.read(config, SESSION);
  assert.deepEqual(r.items.at(-1), { role: "assistant", text: "Test ajouté." });
  assert.equal(r.truncated, false);

  // Aucune session : liste vide, sans erreur.
  assert.deepEqual(reader.read(config, "22222222-2222-4333-8444-555555555555"), { items: [], truncated: false });
});
