// Résolution sûre d'un exécutable dans un PATH fourni explicitement (défense contre la substitution de binaire).
import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

export type ResolvedExecutable = { path: string; realPath: string };

export type ResolveRejection = { dir: string; reason: "world_writable" | "not_regular_file" };

/**
 * Cherche `name` dans les entrées ABSOLUES de `pathEnv` (les entrées relatives ou vides, qui désignent le dossier
 * courant, sont ignorées). Un exécutable modifiable par tous est refusé (POSIX).
 */
export function resolveExecutable(
  name: string,
  pathEnv: string,
  onReject: (r: ResolveRejection) => void = () => {},
): ResolvedExecutable | null {
  if (!/^[A-Za-z0-9._+-]{1,64}$/.test(name)) return null;
  // Séparateur de la plateforme (« ; » sous Windows, où « C:\… » contient « : ») ; extensions PATHEXT sous Windows.
  const exts =
    process.platform === "win32"
      ? [
          "",
          ...(process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD")
            .split(";")
            .filter(Boolean)
            .map((e) => e.toLowerCase()),
        ]
      : [""];
  for (const dir of pathEnv.split(delimiter)) {
    if (!dir || !isAbsolute(dir)) continue;
    let candidate = "";
    let realPath = "";
    for (const ext of exts) {
      try {
        const c = join(dir, name + ext);
        accessSync(c, constants.X_OK);
        const r = realpathSync(c);
        if (process.platform === "win32" && !statSync(r).isFile()) continue;
        candidate = c;
        realPath = r;
        break;
      } catch {
        /* candidat suivant */
      }
    }
    if (!candidate) continue;
    const st = statSync(realPath);
    if (!st.isFile()) {
      onReject({ dir, reason: "not_regular_file" });
      continue;
    }
    // Windows : pas de modes POSIX (Node rapporte 0666 pour tout fichier) ; la protection vient des ACL. Sans cette
    // exception, AUCUN exécutable n'y serait jamais trouvé (constaté en CI : git introuvable).
    if (process.platform !== "win32" && st.mode & 0o002) {
      onReject({ dir, reason: "world_writable" });
      continue;
    }
    return { path: candidate, realPath };
  }
  return null;
}
