// Résolution des icônes de fichiers/dossiers sur le vrai manifeste de material-icon-theme.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { fileIconSvg, folderIconSvg, type IconThemeManifest } from "../src/renderer/lib/material-icons.ts";

const manifest = createRequire(import.meta.url)("material-icon-theme/dist/material-icons.json") as IconThemeManifest;

test("fichiers : nom exact, extension composée, extension simple, défaut", () => {
  assert.equal(fileIconSvg(manifest, "package.json"), "nodejs.svg");
  assert.equal(fileIconSvg(manifest, "Dockerfile"), "docker.svg");
  assert.equal(fileIconSvg(manifest, "button.spec.ts"), "test-ts.svg");
  assert.equal(fileIconSvg(manifest, "types.d.ts"), "typescript-def.svg");
  assert.equal(fileIconSvg(manifest, "main.ts"), "typescript.svg");
  assert.equal(fileIconSvg(manifest, "App.tsx"), "react_ts.svg");
  assert.equal(fileIconSvg(manifest, "sans-extension"), "file.svg");
  assert.equal(fileIconSvg(manifest, ""), "file.svg");
});

test("dossiers : nom connu fermé/ouvert, dossier générique", () => {
  assert.equal(folderIconSvg(manifest, "src", false), "folder-src.svg");
  assert.equal(folderIconSvg(manifest, "src", true), "folder-src-open.svg");
  assert.equal(folderIconSvg(manifest, "node_modules", false), "folder-node.svg");
  assert.equal(folderIconSvg(manifest, "zzz-inconnu", false), "folder.svg");
  assert.equal(folderIconSvg(manifest, "zzz-inconnu", true), "folder-open.svg");
});

test("thème clair : variante _light quand elle existe", () => {
  assert.equal(fileIconSvg(manifest, "Cargo.toml", "dark"), fileIconSvg(manifest, "x.toml", "dark"));
  assert.equal(fileIconSvg(manifest, "x.toml", "light"), "toml_light.svg");
});
