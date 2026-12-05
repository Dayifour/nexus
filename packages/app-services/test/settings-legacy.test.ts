// Réglages d'une version précédente : une clé retirée (ex. `voice`, dictée supprimée) ne fait perdre aucun réglage.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SettingsStore } from "../src/settings.ts";

test("clé retirée ignorée, thème, langue et connecteurs conservés", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nexus-settings-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, "settings.json"),
    JSON.stringify({
      theme: "light",
      language: "en",
      defaultMode: "autonomous",
      apiConnectors: [{ provider: "deepseek", model: "fixture-model", secretRef: "api.deepseek" }],
      voice: { cloudOptIn: true, localWhisperPath: "/opt/whisper" },
      sandboxExtraAllow: ["example.org:443"],
    }),
  );
  const s = new SettingsStore(dir).get();
  assert.equal(s.theme, "light");
  assert.equal(s.language, "en");
  assert.equal(s.defaultMode, "autonomous");
  assert.equal(s.apiConnectors.length, 1);
  assert.deepEqual(s.sandboxExtraAllow, ["example.org:443"]);
  assert.ok(!("voice" in s));
});

test("une valeur invalide revient à son défaut sans emporter les autres réglages", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nexus-settings-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, "settings.json"),
    JSON.stringify({
      theme: "violet",
      language: "en",
      apiConnectors: [
        { provider: "deepseek", model: "fixture-model", secretRef: "api.deepseek" },
        { provider: "inconnu", model: "x", secretRef: "api.x" },
      ],
      sandboxExtraAllow: ["example.org:443", "pas un domaine"],
    }),
  );
  const s = new SettingsStore(dir).get();
  assert.equal(s.theme, "dark", "thème invalide : défaut");
  assert.equal(s.language, "en", "langue gardée");
  assert.deepEqual(
    s.apiConnectors.map((c) => c.provider),
    ["deepseek"],
    "seul l'élément invalide est écarté",
  );
  assert.deepEqual(s.sandboxExtraAllow, ["example.org:443"]);
});
