// Quotas d'abonnement rapportés par les agents (événements `quota`) : mise en forme discrète.
import { fmtDateTime, fmtTime } from "./format.ts";
import { tNow, type TKey } from "../i18n/index.ts";
import type { AgentEvent } from "../types.ts";

export type QuotaEvent = Extract<AgentEvent, { kind: "quota" }>;

const STATUS_KEYS: Record<string, TKey> = {
  allowed: "quota.st.allowed",
  allowed_warning: "quota.st.warning",
  rejected: "quota.st.rejected",
};
const WINDOW_KEYS: Record<string, TKey> = {
  five_hour: "quota.win.fiveHour",
  seven_day: "quota.win.sevenDay",
  seven_day_opus: "quota.win.sevenDayOpus",
};

/** Statut de quota lisible (valeurs connues traduites, sinon la valeur brute sans soulignés). */
export function quotaStatusLabel(status: string): string {
  const k = STATUS_KEYS[status];
  return k ? tNow(k) : status.replace(/_/g, " ");
}

function windowLabel(window: string): string {
  const k = WINDOW_KEYS[window];
  return k ? tNow(k) : window.replace(/_/g, " ");
}

/** Ex. « Quota : 42 % · fenêtre de 5 h · réinit. 18:00 » (ou le statut si aucun pourcentage). */
export function formatQuota(q: QuotaEvent): string {
  const parts = [
    q.utilization !== undefined
      ? tNow("quota.percent", { n: Math.round(q.utilization * 100) })
      : tNow("quota.status", { status: quotaStatusLabel(q.status) }),
  ];
  if (q.window) parts.push(tNow("quota.window", { window: windowLabel(q.window) }));
  if (q.resetsAt) {
    const d = new Date(q.resetsAt);
    if (!Number.isNaN(d.getTime())) {
      const sameDay = d.toDateString() === new Date().toDateString();
      const when = sameDay ? fmtTime(d) : fmtDateTime(d, { weekday: "short", hour: "2-digit", minute: "2-digit" });
      parts.push(tNow("quota.resets", { when }));
    }
  }
  return parts.join(" · ");
}

/** Ton visuel selon la part consommée. */
export function quotaTone(q: QuotaEvent): "neutral" | "warning" | "danger" {
  const u = q.utilization ?? 0;
  if (u >= 0.9 || /reject|exceed|limit/i.test(q.status)) return "danger";
  if (u >= 0.7 || /warn/i.test(q.status)) return "warning";
  return "neutral";
}
