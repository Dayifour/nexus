// Icônes de fichiers et de dossiers en couleur (explorateur, onglets, recherche, diff), reprises du paquet
// material-icon-theme (MIT) : mêmes icônes et mêmes règles que l'extension « Material Icon Theme » de VS Code.
// Les SVG sont émis comme fichiers distincts servis par 'self' (assetsInlineLimit: 0, CSP img-src 'self') ;
// seul l'index nom → URL est dans le bundle. Le manifeste (~450 Ko) est lu une fois au chargement du module.
import manifestJson from "material-icon-theme/dist/material-icons.json?raw";
import { useAppStore } from "../stores/app.ts";
import { fileIconSvg, folderIconSvg, type IconThemeManifest } from "./material-icons.ts";

const manifest = JSON.parse(manifestJson) as IconThemeManifest;

const urls = import.meta.glob<string>("@material-icons/*.svg", { eager: true, query: "?url", import: "default" });
const URL_BY_SVG = new Map<string, string>();
for (const [path, url] of Object.entries(urls)) URL_BY_SVG.set(path.slice(path.lastIndexOf("/") + 1), url);

function Svg({ svg, size }: { svg: string; size: number }) {
  const src = URL_BY_SVG.get(svg) ?? URL_BY_SVG.get("file.svg");
  return (
    <img src={src} width={size} height={size} alt="" aria-hidden draggable={false} className="file-icon shrink-0" />
  );
}

export function FileIcon({ name, size = 16, isProtected }: { name: string; size?: number; isProtected?: boolean }) {
  const theme = useAppStore((s) => s.resolvedTheme);
  return <Svg svg={isProtected ? "lock.svg" : fileIconSvg(manifest, name, theme)} size={size} />;
}

export function FolderIcon({ name = "", open, size = 16 }: { name?: string; open: boolean; size?: number }) {
  const theme = useAppStore((s) => s.resolvedTheme);
  return <Svg svg={folderIconSvg(manifest, name, open, theme)} size={size} />;
}
