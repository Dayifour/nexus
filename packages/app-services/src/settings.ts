// Réglages utilisateur gérés depuis l'interface (remplacent l'édition manuelle de fichiers JSON) et projets récents.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AppSettings } from "@nexus/contracts";

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  language: "fr",
  // Choix du propriétaire (11/10/2026) : copie isolée et relecture par défaut ; Autonome reste à un clic.
  defaultMode: "supervised",
  apiConnectors: [],
  sandboxExtraAllow: [],
};

function writeJsonAtomic(file: string, data: unknown): void {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(tmp, file);
}

export class SettingsStore {
  readonly #file: string;
  readonly #recentFile: string;
  #listeners = new Set<(s: AppSettings) => void>();

  constructor(userDataDir: string) {
    this.#file = join(userDataDir, "settings.json");
    this.#recentFile = join(userDataDir, "recent-projects.json");
  }

  get(): AppSettings {
    if (!existsSync(this.#file)) return structuredClone(DEFAULT_SETTINGS);
    try {
      // Seules les clés connues sont lues : un réglage d'une version précédente (ex. `voice`, dictée retirée) est
      // ignoré au lieu de faire perdre tous les réglages.
      const raw = JSON.parse(readFileSync(this.#file, "utf8")) as Record<string, unknown>;
      // Chaque réglage est validé séparément (et chaque élément d'une liste) : une valeur invalide revient à son
      // défaut sans emporter les autres réglages (connecteurs API, domaines autorisés…).
      const out: Record<string, unknown> = structuredClone(DEFAULT_SETTINGS);
      for (const [key, field] of Object.entries(AppSettings.shape)) {
        if (!(key in raw)) continue;
        const whole = field.safeParse(raw[key]);
        if (whole.success) out[key] = whole.data;
        const element = (field as { element?: { safeParse(v: unknown): { success: boolean; data?: unknown } } })
          .element;
        if (!whole.success && Array.isArray(raw[key]) && element) {
          const items = (raw[key] as unknown[]).flatMap((v) => {
            const one = element.safeParse(v);
            return one.success ? [one.data] : [];
          });
          const kept = field.safeParse(items);
          if (kept.success) out[key] = kept.data;
        }
      }
      const parsed = AppSettings.safeParse(out);
      return parsed.success ? parsed.data : structuredClone(DEFAULT_SETTINGS);
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  set(next: AppSettings): AppSettings {
    const valid = AppSettings.parse(next);
    writeJsonAtomic(this.#file, valid);
    for (const l of this.#listeners) l(valid);
    return valid;
  }

  onChange(listener: (s: AppSettings) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Projets récemment ouverts (identifiant -> date), du plus récent au plus ancien. */
  recent(): Array<{ projectId: string; lastOpenedAt: string }> {
    try {
      const data = JSON.parse(readFileSync(this.#recentFile, "utf8")) as Array<{
        projectId: string;
        lastOpenedAt: string;
      }>;
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  /** Retire un projet de la liste des récents (le projet lui-même et ses sessions ne sont pas touchés). */
  forgetRecent(projectId: string): void {
    writeJsonAtomic(
      this.#recentFile,
      this.recent().filter((r) => r.projectId !== projectId),
    );
  }

  touchRecent(projectId: string, at: string): void {
    const list = [{ projectId, lastOpenedAt: at }, ...this.recent().filter((r) => r.projectId !== projectId)].slice(
      0,
      30,
    );
    writeJsonAtomic(this.#recentFile, list);
  }
}
