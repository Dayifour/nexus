// Markdown des agents : structure attendue et sûreté (aucun lien dangereux, aucun HTML).
import assert from "node:assert/strict";
import test from "node:test";
import { parseInline, parseMarkdown, safeHref } from "../src/renderer/lib/markdown.ts";

test("titres, listes, code, citation, séparateur", () => {
  const md = [
    "# Plan",
    "",
    "Voici **le plan** avec `code` et *accent*.",
    "",
    "- un",
    "- deux",
    "  - deux.a",
    "1. premier",
    "2. second",
    "",
    "> note",
    "",
    "---",
    "```ts",
    "const a = 1;",
    "```",
  ].join("\n");
  const b = parseMarkdown(md);
  assert.deepEqual(
    b.map((x) => x.t),
    ["h", "p", "list", "list", "quote", "hr", "code"],
  );
  const ul = b[2] as Extract<(typeof b)[number], { t: "list" }>;
  assert.equal(ul.ordered, false);
  assert.equal(ul.items.length, 2);
  assert.equal(ul.items[1]!.sub?.[0]?.t, "list");
  const ol = b[3] as Extract<(typeof b)[number], { t: "list" }>;
  assert.equal(ol.ordered, true);
  assert.equal((b[6] as { lang: string }).lang, "ts");
});

test("en ligne : gras, italique, code, snake_case intact", () => {
  assert.deepEqual(parseInline("a **b** `c`"), [
    { t: "text", v: "a " },
    { t: "strong", c: [{ t: "text", v: "b" }] },
    { t: "text", v: " " },
    { t: "code", v: "c" },
  ]);
  assert.deepEqual(parseInline("my_var_name"), [{ t: "text", v: "my_var_name" }]);
  assert.deepEqual(parseInline("2 * 3 * 4"), [{ t: "text", v: "2 * 3 * 4" }]);
});

test("liens : seulement http(s) et mailto", () => {
  assert.equal(safeHref("javascript:alert(1)"), undefined);
  assert.equal(safeHref("file:///etc/passwd"), undefined);
  assert.equal(safeHref("https://example.org"), "https://example.org");
  assert.ok(!JSON.stringify(parseInline("[x](javascript:alert(1))")).includes('"link"'));
  const raw = parseInline("voir https://example.org/a.");
  assert.equal(raw[1]?.t, "link");
});

test("tableau et cases à cocher", () => {
  const b = parseMarkdown("| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] fait\n- [ ] à faire");
  assert.equal(b[0]?.t, "table");
  const list = b[1] as Extract<(typeof b)[number], { t: "list" }>;
  assert.deepEqual(
    list.items.map((i) => i.checked),
    [true, false],
  );
});

test("HTML jamais interprété : reste du texte", () => {
  const b = parseMarkdown("<img src=x onerror=alert(1)>");
  assert.deepEqual(b, [{ t: "p", c: [{ t: "text", v: "<img src=x onerror=alert(1)>" }] }]);
});

test("bloc de code non fermé pendant la diffusion", () => {
  const b = parseMarkdown("texte\n```js\nlet x");
  assert.deepEqual(b.at(-1), { t: "code", lang: "js", v: "let x" });
});
