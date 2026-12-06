// Dates et nombres dans la langue de l'application (et non celle du système d'exploitation).
import { useAppStore } from "../stores/app.ts";

const LOCALES = { fr: "fr-FR", en: "en-US" } as const;

export const appLocale = (): string => LOCALES[useAppStore.getState().lang] ?? "en-US";

export const fmtNumber = (n: number): string => n.toLocaleString(appLocale());

export const fmtTime = (d: Date | string | number): string =>
  new Date(d).toLocaleTimeString(appLocale(), { hour: "2-digit", minute: "2-digit" });

export const fmtTimeSeconds = (d: Date | string | number): string =>
  new Date(d).toLocaleTimeString(appLocale(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export const fmtDateTime = (d: Date | string | number, opts?: Intl.DateTimeFormatOptions): string =>
  new Date(d).toLocaleString(appLocale(), opts ?? { dateStyle: "medium", timeStyle: "short" });

/** Police de code de l'interface (variable CSS `--font-code`), pour Monaco et xterm qui ne lisent pas le CSS. */
export function codeFont(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--font-code").trim();
  return v || "ui-monospace, monospace";
}
