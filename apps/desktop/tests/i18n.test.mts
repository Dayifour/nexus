// Libellés : pluriel, interpolation, et cohérence FR/EN (mêmes clés, mêmes variables).
import assert from "node:assert/strict";
import test from "node:test";
import { en } from "../src/renderer/i18n/en.ts";
import { fr } from "../src/renderer/i18n/fr.ts";
import { interpolate } from "../src/renderer/i18n/interpolate.ts";

test("pluriel : 0 et 1 au singulier en français, 1 seul en anglais", () => {
  const s = "{n} {n|fichier|fichiers}";
  assert.equal(interpolate("fr", s, { n: 0 }), "0 fichier");
  assert.equal(interpolate("fr", s, { n: 1 }), "1 fichier");
  assert.equal(interpolate("fr", s, { n: 2 }), "2 fichiers");
  assert.equal(interpolate("en", "{n} {n|file|files}", { n: 0 }), "0 files");
  assert.equal(interpolate("en", "{n} {n|file|files}", { n: 1 }), "1 file");
  assert.equal(interpolate("fr", "{x|a|b}", {}), "{x|a|b}", "variable absente : laissé tel quel");
});

const vars = (s: string) =>
  [...s.matchAll(/\{(\w+)(?:\|[^{}]*)?\}/g)]
    .map((m) => m[1])
    .filter((v, i, a) => a.indexOf(v) === i)
    .sort();

test("FR et EN : mêmes clés et mêmes variables", () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(fr).sort());
  const drift = Object.keys(fr).filter(
    (k) => JSON.stringify(vars(fr[k as keyof typeof fr])) !== JSON.stringify(vars(en[k as keyof typeof en])),
  );
  assert.deepEqual(drift, [], `variables différentes entre fr et en : ${drift.join(", ")}`);
});

test("aucun pluriel paresseux « (s) » dans les libellés", () => {
  const lazy = [...Object.entries(fr), ...Object.entries(en)].filter(([, v]) => /\w\((s|es|aux)\)/.test(v));
  assert.deepEqual(lazy, []);
});
