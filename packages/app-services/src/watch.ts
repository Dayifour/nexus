// Surveillance de l'arborescence d'un projet (explorateur en direct), regroupée et bornée.
import { existsSync, readdirSync, realpathSync, statSync, watch, type FSWatcher } from "node:fs";
import { join } from "node:path";

const IGNORED_SEGMENTS = new Set([".git", "node_modules", ".vite", "dist", "out", ".next", "coverage", ".turbo"]);

export type FsChange = { path: string; kind: "added" | "changed" | "removed" };

export class ProjectWatcher {
  readonly #watchers = new Map<string, { watchers: Map<string, FSWatcher>; root: string }>();
  readonly #emit: (projectId: string, changes: FsChange[]) => void;

  constructor(emit: (projectId: string, changes: FsChange[]) => void) {
    this.#emit = emit;
  }

  watch(projectId: string, root: string): void {
    if (this.#watchers.has(projectId)) return;
    // Windows : un chemin court 8.3 (« RUNNER~1 ») fait échouer une assertion de libuv dans fs.watch et ARRÊTE le
    // processus (constaté en CI). Le chemin long canonique est surveillé ; les chemins émis restent relatifs.
    try {
      root = realpathSync.native(root);
    } catch {
      /* dossier disparu : la surveillance échouera plus bas, sans conséquence */
    }
    // Un seul projet ouvert à la fois : la surveillance du projet précédent est libérée (descripteurs inotify).
    for (const id of [...this.#watchers.keys()]) this.unwatch(id);
    let pending = new Map<string, FsChange>();
    let timer: NodeJS.Timeout | undefined;
    const flush = () => {
      timer = undefined;
      const changes = [...pending.values()].slice(0, 500);
      pending = new Map();
      if (changes.length) this.#emit(projectId, changes);
    };
    const entry: { watchers: Map<string, FSWatcher>; root: string } = { watchers: new Map(), root };
    const onEvent = (prefix: string) => (eventType: string, filename: string | Buffer | null) => {
      if (!filename) return;
      const rel = prefix + filename.toString().split("\\").join("/");
      if (rel.split("/").some((s) => IGNORED_SEGMENTS.has(s))) return;
      const exists = existsSync(join(root, rel));
      const kind: FsChange["kind"] = eventType === "rename" ? (exists ? "added" : "removed") : "changed";
      pending.set(rel, { path: rel, kind });
      timer ??= setTimeout(flush, 120);
      // Dossier de premier niveau créé ou supprimé : surveillance ajoutée ou retirée.
      if (!prefix && eventType === "rename") {
        if (exists) watchDir(rel);
        else {
          entry.watchers.get(rel)?.close();
          entry.watchers.delete(rel);
        }
      }
    };
    const onError = (key: string) => () => {
      // Un dossier devenu illisible (supprimé…) n'arrête pas la surveillance du reste du projet.
      entry.watchers.get(key)?.close();
      entry.watchers.delete(key);
      if (key === "") {
        console.warn("[nexus] surveillance des fichiers interrompue : l'explorateur ne se met plus à jour seul");
        this.unwatch(projectId);
      }
    };
    // Sous Linux, une surveillance récursive pose un descripteur inotify par dossier, `node_modules` et `.git`
    // compris : la racine est surveillée seule, et chaque dossier de premier niveau non ignoré récursivement.
    const watchDir = (name: string) => {
      if (entry.watchers.has(name) || IGNORED_SEGMENTS.has(name)) return;
      try {
        if (!statSync(join(root, name)).isDirectory()) return;
        const w = watch(join(root, name), { recursive: true }, onEvent(`${name}/`));
        w.on("error", onError(name));
        entry.watchers.set(name, w);
      } catch {
        /* dossier disparu entre-temps ou illisible */
      }
    };
    const top = watch(root, { recursive: false }, onEvent(""));
    top.on("error", onError(""));
    entry.watchers.set("", top);
    for (const d of readdirSync(root, { withFileTypes: true })) if (d.isDirectory()) watchDir(d.name);
    this.#watchers.set(projectId, entry);
  }

  unwatch(projectId: string): void {
    for (const w of this.#watchers.get(projectId)?.watchers.values() ?? []) w.close();
    this.#watchers.delete(projectId);
  }

  closeAll(): void {
    for (const id of this.#watchers.keys()) this.unwatch(id);
  }
}
