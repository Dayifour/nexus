// Arguments des TUI d'agents et hooks d'état injectés (sans lancer de CLI).
import { test } from "node:test";
import assert from "node:assert/strict";
import { geminiHookSettings, interactiveArgs, qwenHookSettings } from "../src/interactive.ts";

const id = "6b0f3c0e-2f4e-4c55-9d1c-6f7a1b2c3d4e";

test("Qwen : session fixée au lancement, reprise de CETTE session (jamais « la plus récente »)", () => {
  const start = interactiveArgs("qwen-cli", "manual", { sessionId: id, resume: false, prompt: "Bonjour" });
  assert.deepEqual(start, ["--session-id", id, "--prompt-interactive", "Bonjour"]);
  const resume = interactiveArgs("qwen-cli", "autonomous", { sessionId: id, resume: true });
  assert.deepEqual(resume, ["--resume", id, "--yolo"]);
  assert.ok(!resume.includes("--continue"));
});

test("Gemini : dossier approuvé, identifiant fixé, approbation automatique seulement en autonome", () => {
  assert.deepEqual(interactiveArgs("gemini-cli", "manual", { sessionId: id, resume: false }), [
    "--skip-trust",
    "--session-id",
    id,
  ]);
  const resume = interactiveArgs("gemini-cli", "sandbox-auto", { sessionId: id, resume: true });
  assert.ok(resume.includes("--yolo"));
  // Reprise de CETTE session (UUID accepté par `--resume` dans Gemini 0.63), jamais « latest ».
  assert.deepEqual(resume.slice(0, 3), ["--skip-trust", "--resume", id]);
  assert.ok(!resume.includes("latest"));
});

test("OpenCode : --auto uniquement dans les modes autonomes", () => {
  assert.ok(interactiveArgs("opencode-cli", "autonomous", { sessionId: id, resume: false }).includes("--auto"));
  assert.ok(!interactiveArgs("opencode-cli", "manual", { sessionId: id, resume: false }).includes("--auto"));
});

test("hooks Gemini et Qwen : événements attendus, réglages système existants conservés", () => {
  const admin = { general: { x: 1 }, hooks: { AfterAgent: [{ hooks: [{ type: "command", command: "audit" }] }] } };
  const g = JSON.parse(geminiHookSettings(admin)) as { general: unknown; hooks: Record<string, unknown[]> };
  assert.deepEqual(g.general, { x: 1 });
  assert.deepEqual(Object.keys(g.hooks).sort(), ["AfterAgent", "AfterTool", "BeforeAgent", "Notification"]);
  assert.equal(g.hooks.AfterAgent!.length, 2, "hook de l'administrateur gardé, le nôtre ajouté");
  assert.match(JSON.stringify(g.hooks.AfterAgent![1]), /printf 'idle\\\\n' >> \\"\$NEXUS_HOOK_FILE\\"/);
  const q = JSON.parse(qwenHookSettings()) as { hooks: Record<string, unknown[]> };
  assert.deepEqual(Object.keys(q.hooks).sort(), ["Notification", "PostToolUse", "Stop", "UserPromptSubmit"]);
});

test("reprise : identifiant natif connu visé (Codex, Hermes, OpenCode), sinon la dernière session du dossier", () => {
  const nativeId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const r = { sessionId: nativeId, resume: true, nativeId };
  assert.deepEqual(interactiveArgs("codex-cli", "manual", r).slice(0, 2), ["resume", nativeId]);
  assert.deepEqual(interactiveArgs("codex-cli", "manual", { sessionId: id, resume: true }).slice(0, 2), [
    "resume",
    "--last",
  ]);
  assert.deepEqual(interactiveArgs("hermes-cli", "manual", r), ["--resume", nativeId]);
  assert.deepEqual(interactiveArgs("opencode-cli", "manual", r), ["--session", nativeId]);
  assert.deepEqual(interactiveArgs("opencode-cli", "manual", { sessionId: id, resume: true }), ["--continue"]);
});
