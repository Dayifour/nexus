// Résolution d'icônes au format « thème d'icônes de fichiers » de VS Code, appliquée au manifeste du paquet
// material-icon-theme (MIT, celui de l'extension « Material Icon Theme »). Fonction pure : le manifeste est passé
// en paramètre, ce qui permet de la tester sous Node sans Vite.

type IconMap = Record<string, string>;

export interface IconThemeManifest {
  iconDefinitions: Record<string, { iconPath: string }>;
  file: string;
  folder: string;
  folderExpanded: string;
  fileNames: IconMap;
  fileExtensions: IconMap;
  folderNames: IconMap;
  folderNamesExpanded: IconMap;
  light?: Partial<Pick<IconThemeManifest, "fileNames" | "fileExtensions" | "folderNames" | "folderNamesExpanded">>;
}

export type IconTheme = "dark" | "light";

/** Correspondance la plus précise d'abord : nom exact, puis extensions composées (`spec.ts`) avant la simple (`ts`). */
function fileIconId(manifest: IconThemeManifest, name: string, theme: IconTheme): string {
  const lower = name.toLowerCase();
  const light = theme === "light" ? manifest.light : undefined;
  const byName = light?.fileNames?.[lower] ?? manifest.fileNames[lower];
  if (byName) return byName;
  // « a.spec.ts » → « spec.ts », puis « ts » ; « .env.local » → « env.local », puis « local ».
  let dot = lower.indexOf(".");
  while (dot !== -1) {
    const ext = lower.slice(dot + 1);
    const byExt = light?.fileExtensions?.[ext] ?? manifest.fileExtensions[ext];
    if (byExt) return byExt;
    dot = lower.indexOf(".", dot + 1);
  }
  return manifest.file;
}

function folderIconId(manifest: IconThemeManifest, name: string, open: boolean, theme: IconTheme): string {
  const lower = name.toLowerCase();
  const light = theme === "light" ? manifest.light : undefined;
  const id = open
    ? (light?.folderNamesExpanded?.[lower] ?? manifest.folderNamesExpanded[lower])
    : (light?.folderNames?.[lower] ?? manifest.folderNames[lower]);
  return id ?? (open ? manifest.folderExpanded : manifest.folder);
}

/** Nom du fichier SVG (sans chemin) correspondant à un identifiant d'icône du manifeste. */
function svgName(manifest: IconThemeManifest, id: string): string {
  const path = manifest.iconDefinitions[id]?.iconPath ?? manifest.iconDefinitions[manifest.file]!.iconPath;
  return path.slice(path.lastIndexOf("/") + 1);
}

export function fileIconSvg(manifest: IconThemeManifest, name: string, theme: IconTheme = "dark"): string {
  return svgName(manifest, fileIconId(manifest, name, theme));
}

export function folderIconSvg(
  manifest: IconThemeManifest,
  name: string,
  open: boolean,
  theme: IconTheme = "dark",
): string {
  return svgName(manifest, folderIconId(manifest, name, open, theme));
}
