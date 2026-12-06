// Accueil (aucun projet ouvert), structuré comme la page de démarrage d'un IDE : actions de départ, projets récents,
// état réel des agents détectés. Un dossier peut être déposé n'importe où sur la page.
import {
  Archive,
  ChevronRight,
  FolderOpen,
  GitBranch,
  Languages,
  Monitor,
  Moon,
  Network,
  Settings,
  Sun,
  TextCursorInput,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { call, pathForFile } from "../api.ts";
import { useT } from "../i18n/index.ts";
import { errorText, importArchive, openFolderDialog, openProjectPath, useOpenPathDialog } from "../lib/actions.ts";
import { useAppStore, type ThemePref } from "../stores/app.ts";
import { useProjectStore } from "../stores/project.ts";
import { relativeTime } from "../sidebar/AgentsView.tsx";
import { NON_AGENT_TOOLS } from "../types.ts";
import { AgentAvatar, agentLoginCommand, agentName, familyOf } from "../ui/AgentAvatar.tsx";
import { AgentSetup, RescanButton } from "../ui/AgentSetup.tsx";
import { Logo } from "../ui/Logo.tsx";
import { ErrorNotice, IconButton, Kbd, Skeleton, Spinner, cx } from "../ui/primitives.tsx";

const THEME_NEXT: Record<ThemePref, ThemePref> = { dark: "light", light: "system", system: "dark" };

function Action({
  icon,
  label,
  hint,
  shortcut,
  busy,
  onClick,
  testId,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  shortcut?: string;
  busy?: boolean;
  onClick(): void;
  testId?: string;
}) {
  return (
    <li data-testid={testId}>
      <button type="button" className="action-item" onClick={onClick} disabled={busy} aria-busy={busy || undefined}>
        <span className="action-icon" aria-hidden>
          {busy ? <Spinner /> : icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="action-label">{label}</span>
          {hint && <span className="action-hint">{hint}</span>}
        </span>
        {shortcut && <Kbd spec={shortcut} />}
      </button>
    </li>
  );
}

function DetectedAgents() {
  const t = useT();
  const inventory = useAppStore((s) => s.inventory);
  useEffect(() => {
    void useAppStore.getState().loadDiagnostics();
  }, []);
  const agents = (inventory.data ?? []).filter((p) => p.installed && !NON_AGENT_TOOLS.has(p.connectorId));
  return (
    <section className="welcome-card" aria-labelledby="agents-h" data-testid="welcome-agents">
      <header className="welcome-card-head">
        <h2 id="agents-h" className="welcome-card-title">
          {t("agents.detected")}
        </h2>
        <RescanButton />
      </header>
      {inventory.loading && !inventory.data && <Skeleton lines={2} />}
      <ErrorNotice error={inventory.error} compact />
      {inventory.data && agents.length === 0 && <AgentSetup />}
      {agents.length > 0 && (
        <ul className="agent-status-list">
          {agents.map((a) => {
            const state = a.authenticated === true ? "ok" : a.authenticated === false ? "off" : "unknown";
            return (
              <li key={a.connectorId} className="agent-status-row">
                <AgentAvatar label={agentName(a.connectorId)} family={familyOf(a.connectorId)} size={22} />
                <span className="agent-status-name">{agentName(a.connectorId)}</span>
                <span className="agent-status-version">{a.version ?? ""}</span>
                <span className={cx("agent-status-state", `is-${state}`)}>
                  <span className="status-dot" aria-hidden />
                  {state === "ok"
                    ? t("agents.connected")
                    : state === "off"
                      ? t("agents.notConnected")
                      : t("agents.authUnknown")}
                </span>
                {state === "off" && (
                  <code
                    className="agent-status-cmd"
                    title={t("agents.loginHelp", { cmd: agentLoginCommand(a.connectorId) })}
                  >
                    {agentLoginCommand(a.connectorId)}
                  </code>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function Welcome() {
  const t = useT();
  const recent = useProjectStore((s) => s.recent);
  const opening = useProjectStore((s) => s.opening);
  const loadRecent = useProjectStore((s) => s.loadRecent);
  const lang = useAppStore((s) => s.lang);
  const theme = useAppStore((s) => s.theme);
  const info = useAppStore((s) => s.info.data);
  const { setLang, setTheme, setSettingsDialogOpen } = useAppStore.getState();
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);

  useEffect(() => {
    void loadRecent();
  }, [loadRecent]);

  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    depth.current = 0;
    setDragging(false);
    const item = e.dataTransfer.items?.[0];
    const entry = item?.webkitGetAsEntry?.();
    if (entry && !entry.isDirectory) {
      toast.error(t("welcome.dropFolderOnly"));
      return;
    }
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const path = pathForFile(file);
    if (!path) {
      toast.error(t("welcome.dropNoPath"));
      return;
    }
    await openProjectPath(path);
  };

  const ThemeIcon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;

  return (
    <div
      className={cx("welcome", dragging && "is-dragging")}
      onDragEnter={(e) => {
        e.preventDefault();
        depth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      }}
      onDrop={(e) => void onDrop(e)}
    >
      <header className="welcome-top">
        <div className="flex items-center gap-1 ml-auto">
          <IconButton label={t("cmd.toggleLang")} onClick={() => setLang(lang === "fr" ? "en" : "fr")}>
            <Languages size={16} />
            <span className="sr-only">{lang.toUpperCase()}</span>
          </IconButton>
          <IconButton label={t(`theme.${theme}`)} onClick={() => setTheme(THEME_NEXT[theme])}>
            <ThemeIcon size={16} />
          </IconButton>
          <IconButton label={t("view.settings")} shortcut="mod+comma" onClick={() => setSettingsDialogOpen(true)}>
            <Settings size={16} />
          </IconButton>
        </div>
      </header>

      <main className="welcome-main">
        <div className="welcome-intro">
          <Logo size={44} />
          <div className="min-w-0">
            <h1 className="welcome-title">Nexus AI</h1>
            <p className="welcome-subtitle">{t("welcome.tagline")}</p>
          </div>
        </div>

        <div className="welcome-grid">
          <section
            className={cx("welcome-card", dragging && "is-drop-target")}
            aria-labelledby="start-h"
            data-testid="dropzone"
          >
            <header className="welcome-card-head">
              <h2 id="start-h" className="welcome-card-title">
                {t("welcome.start")}
              </h2>
            </header>
            <ul className="action-list">
              <Action
                icon={<FolderOpen size={16} />}
                label={t("welcome.openFolder")}
                shortcut="mod+o"
                busy={opening}
                onClick={() => void openFolderDialog()}
              />
              <Action
                icon={<TextCursorInput size={16} />}
                label={t("welcome.openPath")}
                onClick={() => useOpenPathDialog.getState().setOpen(true)}
              />
              <Action
                testId="orchestra-hero"
                icon={<Network size={16} />}
                label={t("orch.launchShort")}
                hint={t("welcome.orchestraHint")}
                onClick={() => {
                  // Sans projet : on choisit d'abord le dossier ; le dialogue s'ouvre seulement si un projet a été ouvert.
                  void openFolderDialog().then((opened) => {
                    if (opened) useAppStore.getState().setOrchestraDialogOpen(true);
                  });
                }}
              />
              <Action icon={<Archive size={16} />} label={t("welcome.import")} onClick={() => void importArchive()} />
            </ul>
            <p className="welcome-drop-hint" aria-live="polite">
              {dragging ? t("welcome.dropRelease") : t("welcome.dropTitle")}
            </p>
          </section>

          <section className="welcome-card" aria-labelledby="recent-h">
            <header className="welcome-card-head">
              <h2 id="recent-h" className="welcome-card-title">
                {t("welcome.recent")}
              </h2>
            </header>
            {recent.loading && !recent.data && <Skeleton lines={4} />}
            <ErrorNotice error={recent.error} compact />
            {recent.data && recent.data.length === 0 && <p className="recent-empty">{t("welcome.noRecent")}</p>}
            <ul className="recent-list" data-testid="recent-projects">
              {recent.data?.slice(0, 8).map((p) => (
                <li key={p.projectId}>
                  <button type="button" className="recent-item" onClick={() => void openProjectPath(p.rootPath)}>
                    <span className="min-w-0 flex-1">
                      <span className="recent-name">
                        {p.name}
                        {p.isGitRepository && (
                          <GitBranch size={11} className="inline ml-1.5 text-fg-subtle" aria-label="Git" />
                        )}
                      </span>
                      <span className="recent-path">{p.rootPath}</span>
                    </span>
                    <span className="recent-time">
                      {relativeTime("lastOpenedAt" in p && p.lastOpenedAt ? p.lastOpenedAt : p.createdAt, lang)}
                    </span>
                    <ChevronRight size={14} className="recent-arrow" aria-hidden />
                  </button>
                  <IconButton
                    size="sm"
                    className="recent-forget"
                    label={t("welcome.forgetRecent")}
                    onClick={() =>
                      void call("projects.forgetRecent", { projectId: p.projectId }).then(
                        () => loadRecent(),
                        (e: unknown) => toast.error(errorText(e)),
                      )
                    }
                  >
                    <X size={13} />
                  </IconButton>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <DetectedAgents />
      </main>

      <footer className="welcome-footer">
        <span>{t("welcome.localFirst")}</span>
        <span className="flex items-center gap-3">
          <span>
            <Kbd spec="mod+shift+p" /> {t("cmd.palette")}
          </span>
          {info && <span className="font-mono">v{info.appVersion}</span>}
        </span>
      </footer>
    </div>
  );
}
