// Barre latérale « Orchestres » : lancer un orchestre, retrouver ceux du projet (phase en direct, recherche).
import * as CM from "@radix-ui/react-context-menu";
import { Copy, Network, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { call } from "../api.ts";
import { errorText } from "../lib/actions.ts";
import { confirmAction } from "../ui/dialog.tsx";
import { useEffect, useMemo, useState } from "react";
import { tNow, useT, useTd } from "../i18n/index.ts";
import { useAppStore } from "../stores/app.ts";
import { useOrchestraStore } from "../stores/orchestra.ts";
import { AgentAvatar, agentName, familyOf } from "../ui/AgentAvatar.tsx";
import { Button, EmptyState, ErrorNotice, IconButton, SectionTitle, Skeleton, cx } from "../ui/primitives.tsx";
import { getDock, openOrchestra, useDockState } from "../workbench/dock.ts";
import { relativeTime } from "./AgentsView.tsx";

const LIVE = new Set(["planning", "awaiting_approval", "running", "summarizing"]);

interface Row {
  missionId: string;
  goal: string;
  phase?: string;
  createdAt?: string;
  lead?: string;
  members: string[];
}

/** Suppression confirmée : état, fil et copie de travail (travail non intégré perdu). */
async function deleteOrchestra(r: Row): Promise<void> {
  const ok = await confirmAction({
    title: tNow("orch.deleteTitle", { name: r.goal.split("\n")[0]!.slice(0, 80) }),
    body: tNow("orch.deleteBody"),
    confirmLabel: tNow("common.delete"),
    cancelLabel: tNow("common.cancel"),
    danger: true,
  });
  if (!ok) return;
  try {
    await call("orchestra.delete", { missionId: r.missionId });
  } catch (e) {
    toast.error(errorText(e));
    return;
  }
  getDock()?.getPanel(`orchestra:${r.missionId}`)?.api.close();
  void useOrchestraStore.getState().refresh();
}

export function OrchestraView() {
  const t = useT();
  const td = useTd();
  const lang = useAppStore((s) => s.lang);
  const list = useOrchestraStore((s) => s.list);
  const live = useOrchestraStore((s) => s.live);
  const refresh = useOrchestraStore((s) => s.refresh);
  const activeId = useDockState((s) => s.activePanelId);
  const [query, setQuery] = useState("");

  useEffect(() => {
    // Un seul essai automatique : en cas d'échec, l'erreur reste affichée (bouton Rafraîchir), sans boucle d'appels.
    if (!list.data && !list.loading && !list.error) void refresh();
  }, [list.data, list.loading, list.error, refresh]);

  // Orchestres connus + ceux dont le fil arrive en direct avant le prochain rafraîchissement de la liste.
  const rows = useMemo<Row[]>(() => {
    const known: Row[] = (list.data ?? []).map((o) => ({
      missionId: o.missionId,
      goal: o.goal,
      phase: o.phase,
      createdAt: o.createdAt,
      lead: o.leadConnectorId,
      members: o.memberConnectorIds,
    }));
    for (const [missionId, feed] of Object.entries(live)) {
      if (known.some((k) => k.missionId === missionId) || feed.length === 0) continue;
      const phase = [...feed].reverse().find((e) => e.kind === "phase")?.text;
      known.unshift({
        missionId,
        goal: feed.find((e) => e.kind === "plan")?.text.split("\n")[0] ?? t("orch.untitled"),
        ...(phase && { phase }),
        createdAt: feed[0]?.at,
        members: [],
      });
    }
    const q = query.trim().toLowerCase();
    return q ? known.filter((r) => `${r.goal} ${r.members.join(" ")}`.toLowerCase().includes(q)) : known;
  }, [list.data, live, query, t]);

  return (
    <section className="sidebar-view" aria-label={t("view.orchestra")}>
      <SectionTitle
        actions={
          <IconButton size="sm" label={t("common.refresh")} onClick={() => void refresh()}>
            <RefreshCw size={13} className={cx(list.loading && "spin")} />
          </IconButton>
        }
      >
        {t("view.orchestra")}
      </SectionTitle>
      <div className="px-3 pb-3">
        <Button
          variant="primary"
          size="lg"
          className="w-full"
          icon={<Plus size={16} />}
          onClick={() => useAppStore.getState().setOrchestraDialogOpen(true)}
        >
          {t("orch.launchShort")}
        </Button>
        <p className="text-[12px] text-fg-subtle mt-2 leading-snug">{t("orch.tagline")}</p>
      </div>
      <div className="px-3 pb-2">
        <label className="relative block">
          <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            className="input input-sm"
            style={{ paddingLeft: 26 }}
            placeholder={t("orch.search")}
            aria-label={t("orch.search")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <div className="scroll-area flex-1" data-testid="orchestra-list">
        <div className="px-2">
          <ErrorNotice error={list.error} compact />
        </div>
        {list.loading && !list.data && (
          <div className="px-3">
            <Skeleton lines={3} />
          </div>
        )}
        {rows.length === 0 && !list.loading && (
          <EmptyState icon={<Network size={24} />} title={query ? t("orch.noMatch") : t("orch.emptyTitle")}>
            {query ? null : t("orch.emptyBody")}
          </EmptyState>
        )}
        {rows.map((r) => (
          <CM.Root key={r.missionId}>
            <CM.Trigger asChild>
              <button
                key={r.missionId}
                type="button"
                className={cx("session-row orch-row", activeId === `orchestra:${r.missionId}` && "is-active")}
                onClick={() => openOrchestra(r.missionId, r.goal.split("\n")[0] ?? r.goal)}
                data-testid="orchestra-row"
              >
                <span
                  className={cx(
                    "orch-phase-dot",
                    r.phase && `is-${r.phase}`,
                    r.phase && LIVE.has(r.phase) && "is-live",
                  )}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="session-row-title">{r.goal}</span>
                  <span className="session-row-meta">
                    {r.phase ? td("orch.phase.", r.phase) : t("orch.phase.running")}
                    {r.members.length > 0 && (
                      <span className="orch-row-avatars" aria-label={r.members.map(agentName).join(", ")}>
                        {[...new Set([r.lead, ...r.members].filter((x): x is string => Boolean(x)))]
                          .slice(0, 5)
                          .map((m) => (
                            <AgentAvatar key={m} label={agentName(m)} family={familyOf(m)} size={14} />
                          ))}
                      </span>
                    )}
                  </span>
                </span>
                {r.createdAt && <span className="session-row-time">{relativeTime(r.createdAt, lang)}</span>}
              </button>
            </CM.Trigger>
            <CM.Portal>
              <CM.Content className="menu" collisionPadding={8}>
                <CM.Item
                  className="menu-item"
                  onSelect={() => openOrchestra(r.missionId, r.goal.split("\n")[0] ?? r.goal)}
                >
                  <Network size={14} /> {t("orch.open")}
                </CM.Item>
                <CM.Item
                  className="menu-item"
                  onSelect={() => void navigator.clipboard?.writeText(r.goal).catch(() => {})}
                >
                  <Copy size={14} /> {t("orch.copyGoal")}
                </CM.Item>
                {!(r.phase && LIVE.has(r.phase)) && (
                  <>
                    <CM.Separator className="menu-sep" />
                    <CM.Item className="menu-item menu-danger" onSelect={() => void deleteOrchestra(r)}>
                      <Trash2 size={14} /> {t("orch.delete")}
                    </CM.Item>
                  </>
                )}
              </CM.Content>
            </CM.Portal>
          </CM.Root>
        ))}
      </div>
    </section>
  );
}
