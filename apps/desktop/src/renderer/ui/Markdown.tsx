// Rendu React du Markdown des agents (voir lib/markdown.ts). Texte uniquement, jamais d'HTML interprété.
// Les liens issus d'un agent (contenu non fiable) n'ouvrent rien : un clic copie l'adresse.
import { Check, Copy } from "lucide-react";
import { memo, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { tNow, useT } from "../i18n/index.ts";
import { parseMarkdown, type Inline, type MdBlock } from "../lib/markdown.ts";

function inlines(nodes: Inline[], key = ""): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}${i}`;
    switch (n.t) {
      case "text":
        return n.v;
      case "strong":
        return <strong key={k}>{inlines(n.c, k)}</strong>;
      case "em":
        return <em key={k}>{inlines(n.c, k)}</em>;
      case "del":
        return <del key={k}>{inlines(n.c, k)}</del>;
      case "code":
        return (
          <code key={k} className="md-code">
            {n.v}
          </code>
        );
      case "link":
        return (
          <button
            key={k}
            type="button"
            className="md-link"
            title={tNow("md.copyLink", { url: n.href })}
            onClick={() =>
              void navigator.clipboard.writeText(n.href).then(
                () => toast.success(tNow("md.linkCopied")),
                () => {},
              )
            }
          >
            {inlines(n.c, k)}
          </button>
        );
    }
  });
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="md-pre">
      <div className="md-pre-bar">
        <span>{lang || "text"}</span>
        <button
          type="button"
          className="md-pre-copy"
          aria-label={t("md.copyCode")}
          onClick={() =>
            void navigator.clipboard.writeText(code).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
              },
              () => {},
            )
          }
        >
          {copied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
        </button>
      </div>
      <pre className="code-block">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function blocks(list: MdBlock[], key = ""): ReactNode[] {
  return list.map((b, i) => {
    const k = `${key}${i}`;
    switch (b.t) {
      case "h": {
        const H = (["h3", "h4", "h5", "h6"] as const)[b.level - 1]!;
        return (
          <H key={k} className={`md-h md-h${b.level}`}>
            {inlines(b.c, k)}
          </H>
        );
      }
      case "p":
        return <p key={k}>{inlines(b.c, k)}</p>;
      case "code":
        return <CodeBlock key={k} lang={b.lang} code={b.v} />;
      case "quote":
        return (
          <blockquote key={k} className="md-quote">
            {blocks(b.c, k)}
          </blockquote>
        );
      case "hr":
        return <hr key={k} className="md-hr" />;
      case "list": {
        const items = b.items.map((it, j) => (
          <li key={j} className={it.checked !== undefined ? "md-task" : undefined}>
            {it.checked !== undefined && <input type="checkbox" checked={it.checked} readOnly tabIndex={-1} />}
            <span>{inlines(it.c, `${k}-${j}`)}</span>
            {it.sub && blocks(it.sub, `${k}-${j}-`)}
          </li>
        ));
        return b.ordered ? (
          <ol key={k} start={b.start}>
            {items}
          </ol>
        ) : (
          <ul key={k}>{items}</ul>
        );
      }
      case "table":
        return (
          <div key={k} className="md-table-wrap">
            <table className="md-table">
              <thead>
                <tr>
                  {b.head.map((c, j) => (
                    <th key={j}>{inlines(c)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r, j) => (
                  <tr key={j}>
                    {r.map((c, x) => (
                      <td key={x}>{inlines(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}

export const Markdown = memo(function Markdown({ text, className }: { text: string; className?: string }) {
  const tree = useMemo(() => parseMarkdown(text), [text]);
  return <div className={className ?? "rich-text md"}>{blocks(tree)}</div>;
});
