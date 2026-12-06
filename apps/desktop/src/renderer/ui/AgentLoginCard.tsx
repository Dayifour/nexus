// Carte d'un agent installé mais non connecté (dialogues « Nouvelle session » et « Nouvel orchestre ») : badge court
// et bouton « Se connecter » qui ouvre un terminal sur la commande de connexion du CLI, au lieu d'une longue consigne.
import { LogIn } from "lucide-react";
import { useT } from "../i18n/index.ts";
import { connectAgent } from "../lib/agent-login.ts";
import { AgentAvatar, agentLoginCommand, agentName, familyOf } from "./AgentAvatar.tsx";
import { authHelp } from "./AgentChip.tsx";

export function AgentLoginCard({
  connectorId,
  avatarSize = 26,
  onBeforeConnect,
}: {
  connectorId: string;
  avatarSize?: number;
  /** Appelé avant l'ouverture du terminal (ex. fermer la boîte de dialogue ; la saisie en cours est conservée). */
  onBeforeConnect?: () => void;
}) {
  const t = useT();
  const name = agentName(connectorId);
  return (
    <div
      className="agent-card is-unconnected"
      data-testid={`agent-login-${connectorId}`}
      title={authHelp(t, connectorId)}
    >
      <AgentAvatar label={name} family={familyOf(connectorId)} size={avatarSize} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{name}</span>
        <span className="agent-card-status">
          <span className="agent-card-badge">{t("agents.notConnected")}</span>
          <button
            type="button"
            className="agent-connect-btn"
            aria-label={t("agents.connectAria", { name, cmd: agentLoginCommand(connectorId) })}
            onClick={() => {
              onBeforeConnect?.();
              connectAgent(connectorId);
            }}
          >
            <LogIn size={11} aria-hidden />
            {t("agents.connect")}
          </button>
        </span>
      </span>
    </div>
  );
}
