// PATH de l'utilisateur tel que le voit son shell de connexion. Lancé depuis le Finder, le Dock ou un raccourci
// `.desktop`, Nexus hérite d'un PATH minimal (`/usr/bin:/bin…`) : les CLI installées par npm, nvm, Homebrew ou dans
// `~/.local/bin` seraient introuvables. Même approche que VS Code : le shell de connexion est interrogé une fois.
import { existsSync } from "node:fs";
import { delimiter, isAbsolute } from "node:path";
import { runProcess } from "@nexus/process-supervisor";

const MARK = "__NEXUS_PATH__";

/** PATH du shell de connexion (`$SHELL -ilc`), ou `undefined` (Windows, pas de shell, délai dépassé, sortie illisible). */
export async function loginShellPath(
  env: Record<string, string | undefined>,
  platform: NodeJS.Platform = process.platform,
  timeoutMs = 4000,
): Promise<string | undefined> {
  if (platform === "win32") return undefined;
  const shell = env.SHELL;
  if (!shell || !isAbsolute(shell) || !existsSync(shell)) return undefined;
  let out = "";
  // Commande fixe (aucune donnée extérieure n'y est insérée) : seule la valeur de $PATH est imprimée entre marqueurs,
  // le bruit éventuel des fichiers de démarrage du shell est ignoré.
  const r = await runProcess({
    file: shell,
    args: ["-ilc", `printf '${MARK}%s${MARK}' "$PATH"`],
    cwd: env.HOME && isAbsolute(env.HOME) ? env.HOME : "/",
    env: Object.fromEntries(
      (["HOME", "USER", "LOGNAME", "SHELL", "LANG"] as const).flatMap((k) => (env[k] ? [[k, env[k]!]] : [])),
    ),
    timeoutMs,
    maxOutputBytes: 1 << 20,
    onChunk: (c, ch) => {
      if (ch === "stdout") out += c;
    },
  }).catch(() => undefined);
  if (!r || r.timedOut) return undefined;
  const m = new RegExp(`${MARK}([^\\n]*?)${MARK}`).exec(out);
  const path = m?.[1]?.trim();
  return path && path.split(delimiter).some((d) => isAbsolute(d)) ? path : undefined;
}

/**
 * Entrées du processus d'abord (lancé depuis un terminal, son PATH fait foi : environnement virtuel activé…), puis
 * celles du shell de connexion qui manquent ; sans doublon.
 */
export function mergePath(processPath: string | undefined, shellPath: string | undefined): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const d of [...(processPath ?? "").split(delimiter), ...(shellPath ?? "").split(delimiter)]) {
    if (!d || !isAbsolute(d) || seen.has(d)) continue;
    seen.add(d);
    out.push(d);
  }
  return out.join(delimiter);
}
