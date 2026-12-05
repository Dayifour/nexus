// Markdown des agents → arbre de blocs et de segments (pur, sans dépendance, testable sous Node).
// Sous-ensemble courant des réponses d'agents : titres, paragraphes, listes (puces, numérotées, cases), citations,
// blocs de code, séparateurs, tableaux ; en ligne : gras, italique, barré, code, liens. Aucun HTML n'est jamais
// interprété : le rendu React n'utilise que du texte.

export type Inline =
  | { t: "text"; v: string }
  | { t: "strong"; c: Inline[] }
  | { t: "em"; c: Inline[] }
  | { t: "del"; c: Inline[] }
  | { t: "code"; v: string }
  | { t: "link"; href: string; c: Inline[] };

export type ListItem = { c: Inline[]; checked?: boolean; sub?: MdBlock[] };

export type MdBlock =
  | { t: "h"; level: 1 | 2 | 3 | 4; c: Inline[] }
  | { t: "p"; c: Inline[] }
  | { t: "code"; lang: string; v: string }
  | { t: "quote"; c: MdBlock[] }
  | { t: "list"; ordered: boolean; start: number; items: ListItem[] }
  | { t: "hr" }
  | { t: "table"; head: Inline[][]; rows: Inline[][][] };

/** Liens acceptés : web et courriel seulement (jamais javascript:, file:, data:…). */
export function safeHref(href: string): string | undefined {
  const h = href.trim();
  return /^(https?:\/\/|mailto:)/i.test(h) ? h : undefined;
}

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ t: "text", v: buf });
    buf = "";
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    const rest = src.slice(i);
    // Échappement : \* \_ \` …
    if (ch === "\\" && i + 1 < src.length && /[\\`*_~[\]()#>+\-.!|]/.test(src[i + 1]!)) {
      buf += src[i + 1];
      i += 2;
      continue;
    }
    if (ch === "`") {
      const ticks = /^`+/.exec(rest)![0];
      const end = src.indexOf(ticks, i + ticks.length);
      if (end > 0) {
        flush();
        out.push({ t: "code", v: src.slice(i + ticks.length, end).replace(/^ (.*) $/, "$1") });
        i = end + ticks.length;
        continue;
      }
    }
    const pair = /^(\*\*|__|~~)/.exec(rest);
    if (pair) {
      const mark = pair[1]!;
      const end = src.indexOf(mark, i + 2);
      if (end > i + 2) {
        flush();
        const inner = parseInline(src.slice(i + 2, end));
        out.push(mark === "~~" ? { t: "del", c: inner } : { t: "strong", c: inner });
        i = end + 2;
        continue;
      }
    }
    if (ch === "*" || ch === "_") {
      // Italique : pas pour un « _ » au milieu d'un mot (snake_case), ni pour une étoile suivie d'une espace.
      const prev = i > 0 ? src[i - 1]! : " ";
      const okStart = !/\s/.test(src[i + 1] ?? " ") && (ch === "*" || !/\w/.test(prev));
      const end = okStart ? src.indexOf(ch, i + 1) : -1;
      if (end > i + 1 && !/\s/.test(src[end - 1]!) && (ch === "*" || !/\w/.test(src[end + 1] ?? " "))) {
        flush();
        out.push({ t: "em", c: parseInline(src.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (ch === "[") {
      const m = /^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(rest);
      if (m) {
        flush();
        const href = safeHref(m[2]!);
        if (href) out.push({ t: "link", href, c: parseInline(m[1]!) });
        else out.push(...parseInline(m[1]!));
        i += m[0].length;
        continue;
      }
    }
    // Lien brut https://…
    if ((ch === "h" || ch === "H") && /^https?:\/\//i.test(rest) && !/\w/.test(src[i - 1] ?? " ")) {
      const m = /^https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/i.exec(rest);
      if (m) {
        flush();
        out.push({ t: "link", href: m[0], c: [{ t: "text", v: m[0] }] });
        i += m[0].length;
        continue;
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const BULLET = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((c) => parseInline(c.trim()));

export function parseMarkdown(text: string): MdBlock[] {
  return parseLines(text.replace(/\r\n?/g, "\n").split("\n"));
}

function parseLines(lines: string[]): MdBlock[] {
  const out: MdBlock[] = [];
  let i = 0;
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) out.push({ t: "p", c: parseInline(para.join("\n")) });
    para = [];
  };
  while (i < lines.length) {
    const line = lines[i]!;
    const fence = FENCE.exec(line);
    if (fence) {
      flushPara();
      const mark = fence[1]!;
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trimStart().startsWith(mark)) body.push(lines[i++]!);
      i++; // clôture (ou fin du texte : bloc non fermé pendant la diffusion, rendu tel quel)
      out.push({ t: "code", lang: fence[2] ?? "", v: body.join("\n") });
      continue;
    }
    if (!line.trim()) {
      flushPara();
      i++;
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      flushPara();
      out.push({ t: "h", level: Math.min(4, h[1]!.length) as 1 | 2 | 3 | 4, c: parseInline(h[2]!) });
      i++;
      continue;
    }
    if (HR.test(line)) {
      flushPara();
      out.push({ t: "hr" });
      i++;
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      flushPara();
      const body: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i]!)) body.push(lines[i++]!.replace(/^\s{0,3}> ?/, ""));
      out.push({ t: "quote", c: parseLines(body) });
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]!)) {
      flushPara();
      const head = cells(line);
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i]!.includes("|") && lines[i]!.trim()) rows.push(cells(lines[i++]!));
      out.push({ t: "table", head, rows });
      continue;
    }
    const b = BULLET.exec(line);
    if (b && (para.length === 0 || b[1]!.length === 0)) {
      flushPara();
      const baseIndent = b[1]!.length;
      const ordered = /\d/.test(b[2]!);
      const start = ordered ? Number.parseInt(b[2]!, 10) : 1;
      const items: ListItem[] = [];
      while (i < lines.length) {
        const m = BULLET.exec(lines[i]!);
        if (!m || m[1]!.length !== baseIndent || /\d/.test(m[2]!) !== ordered) break;
        let content = m[3]!;
        let checked: boolean | undefined;
        const task = /^\[([ xX])\]\s+(.*)$/.exec(content);
        if (task) {
          checked = task[1] !== " ";
          content = task[2]!;
        }
        i++;
        // Lignes suivantes : sous-liste (plus indentée) ou suite du même élément.
        const nested: string[] = [];
        while (i < lines.length && lines[i]!.trim()) {
          const next = lines[i]!;
          const nm = BULLET.exec(next);
          const indent = /^\s*/.exec(next)![0].length;
          if (nm && indent <= baseIndent) break;
          if (indent <= baseIndent && !nested.length) break;
          nested.push(next.slice(Math.min(indent, baseIndent + 2)));
          i++;
        }
        const firstNested = nested.findIndex((l) => BULLET.test(l));
        const cont = firstNested < 0 ? nested : nested.slice(0, firstNested);
        const subLines = firstNested < 0 ? [] : nested.slice(firstNested);
        items.push({
          c: parseInline([content, ...cont.map((l) => l.trim())].join("\n")),
          ...(checked !== undefined && { checked }),
          ...(subLines.length && { sub: parseLines(subLines) }),
        });
        // Une ligne vide entre deux éléments de la même liste ne la coupe pas.
        if (i < lines.length && !lines[i]!.trim()) {
          const after = lines[i + 1];
          const am = after ? BULLET.exec(after) : null;
          if (am && am[1]!.length === baseIndent && /\d/.test(am[2]!) === ordered) i++;
        }
      }
      out.push({ t: "list", ordered, start, items });
      continue;
    }
    para.push(line);
    i++;
  }
  flushPara();
  return out;
}
