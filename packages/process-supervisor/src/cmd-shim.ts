// Windows : les CLI installées par npm (Gemini, Qwen, Codex, OpenCode…) sont des fichiers `.cmd`. Depuis le correctif
// de sécurité de Node (CVE-2024-27980), un `.cmd` ne se lance plus sans shell, et Nexus n'utilise jamais de shell.
// On lit donc le lanceur généré par npm (cmd-shim) pour en tirer la vraie commande : `node <script>` ou l'`.exe` visé,
// lancée directement avec un tableau d'arguments.
import { existsSync, readFileSync, statSync } from "node:fs";
import { win32 } from "node:path";

export type ShimTarget = { file: string; prefixArgs: string[] };

/**
 * Cible d'un lanceur npm (`cmd-shim`) : la dernière commande de la forme `"%dp0%\…" %*` (ou `%~dp0`), précédée ou non
 * de l'interpréteur `"%_prog%"`. `undefined` si le contenu n'a pas cette forme (lanceur écrit à la main) : il n'est
 * alors jamais exécuté, car le reproduire sans shell serait deviner.
 */
export function parseCmdShim(content: string): { interpreter: boolean; relTarget: string } | undefined {
  const re = /("%_prog%"\s+)?"%~?dp0%?\\([^"%]+)"\s+%\*/g;
  let last: RegExpExecArray | undefined;
  for (let m = re.exec(content); m; m = re.exec(content)) last = m;
  if (!last) return undefined;
  return { interpreter: Boolean(last[1]), relTarget: last[2]! };
}

/**
 * Résout un lanceur `.cmd` / `.bat` en commande lançable sans shell. Le script visé doit se trouver sous le dossier
 * du lanceur (jamais ailleurs). L'interpréteur est le `node.exe` voisin s'il existe (comme le fait le lanceur), sinon
 * `node` résolu par `findNode` dans le PATH construit.
 */
export function resolveCmdShim(
  shimPath: string,
  findNode: () => string | undefined,
  read: (p: string) => string = (p) => readFileSync(p, "utf8"),
): ShimTarget | undefined {
  let content: string;
  try {
    content = read(shimPath);
  } catch {
    return undefined;
  }
  const parsed = parseCmdShim(content);
  if (!parsed) return undefined;
  const base = win32.dirname(shimPath);
  const target = win32.normalize(win32.join(base, parsed.relTarget));
  const rel = win32.relative(base, target);
  if (!rel || rel.startsWith("..") || win32.isAbsolute(rel)) return undefined;
  if (!parsed.interpreter) {
    // Lanceur direct d'un exécutable (ex. binaire natif livré par le paquet npm).
    return /\.exe$/i.test(target) ? { file: target, prefixArgs: [] } : undefined;
  }
  const local = win32.join(base, "node.exe");
  const node = existsFile(local) ? local : findNode();
  if (!node) return undefined;
  return { file: node, prefixArgs: [target] };
}

function existsFile(p: string): boolean {
  try {
    return existsSync(p) && statSync(p).isFile();
  } catch {
    return false;
  }
}
