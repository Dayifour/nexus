// Surveillance de l'arborescence : modifications regroupées, dossiers ignorés (node_modules, .git) jamais surveillés,
// dossier de premier niveau créé après coup pris en compte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProjectWatcher, type FsChange } from "../src/watch.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("surveillance : fichiers du projet signalés, dossiers ignorés exclus, nouveau dossier suivi", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "nexus-watch-"));
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, "node_modules", "pkg"), { recursive: true });
  const seen: FsChange[] = [];
  const w = new ProjectWatcher((_id, changes) => seen.push(...changes));
  t.after(() => {
    w.closeAll();
    rmSync(root, { recursive: true, force: true });
  });
  w.watch("p", root);
  writeFileSync(join(root, "README.md"), "x");
  writeFileSync(join(root, "src", "a.ts"), "x");
  writeFileSync(join(root, "node_modules", "pkg", "index.js"), "x");
  await wait(400);
  mkdirSync(join(root, "docs"));
  await wait(200);
  writeFileSync(join(root, "docs", "b.md"), "x");
  await wait(400);
  const paths = new Set(seen.map((c) => c.path));
  assert.ok(paths.has("README.md"), "fichier à la racine");
  assert.ok(paths.has("src/a.ts"), "fichier dans un sous-dossier");
  assert.ok(paths.has("docs/b.md"), "dossier créé après coup surveillé");
  assert.ok(![...paths].some((p) => p.startsWith("node_modules")), "node_modules ignoré");
});
