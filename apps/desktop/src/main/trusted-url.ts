// Origine de confiance du contenu de l'application (pur, testable sous Node sur toutes les plateformes).
import nodePath from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Serveur Vite en développement, fichiers empaquetés du renderer sinon. Sous Windows, le chemin d'une URL `file:`
 * (« /C:/… ») n'est jamais égal à un chemin natif (« C:\… ») : comparaison après conversion, insensible à la casse.
 */
export function isTrustedAppUrl(
  url: string,
  devServerUrl: string | undefined,
  rendererDir: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (devServerUrl) {
    try {
      if (parsed.origin === new URL(devServerUrl).origin) return true;
    } catch {
      /* URL de développement invalide : ignorée */
    }
  }
  if (parsed.protocol !== "file:") return false;
  const win = platform === "win32";
  const p = win ? nodePath.win32 : nodePath.posix;
  let filePath: string;
  try {
    filePath = fileURLToPath(parsed, { windows: win });
  } catch {
    return false;
  }
  const norm = (x: string) => (win ? p.resolve(x).toLowerCase() : p.resolve(x));
  const rel = p.relative(norm(rendererDir), norm(filePath));
  return rel === "" || (!rel.startsWith("..") && !p.isAbsolute(rel));
}
