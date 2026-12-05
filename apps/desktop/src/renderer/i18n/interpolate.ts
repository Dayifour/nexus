// Interpolation des libellés, sans dépendance (testable sous Node) : `{nom}` et pluriel `{nom|singulier|pluriel}`.

export type Lang = "fr" | "en";

/** Singulier en français pour 0 et 1, en anglais pour 1 seulement (règles CLDR « one »). */
export function isOne(lang: Lang, n: number): boolean {
  return lang === "fr" ? Math.abs(n) < 2 : n === 1;
}

/** « {n} {n|fichier|fichiers} ». Une variable non numérique choisit le pluriel ; une variable absente reste telle quelle. */
export function interpolate(lang: Lang, text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text;
  let out = text.replace(/\{(\w+)\|([^|{}]*)\|([^|{}]*)\}/g, (whole, name: string, one: string, other: string) => {
    if (!(name in vars)) return whole;
    const n = Number(vars[name]);
    return Number.isFinite(n) && isOne(lang, n) ? one : other;
  });
  for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
  return out;
}
