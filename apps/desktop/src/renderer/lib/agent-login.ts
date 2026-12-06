// Connexion d'un agent depuis l'interface : ouvre un terminal du projet et y tape la commande de connexion du CLI
// (« gemini », « qwen »…). L'inventaire est relu quand ce terminal se termine.
import { tNow } from "../i18n/index.ts";
import { agentLoginCommand, agentName } from "../ui/AgentAvatar.tsx";
import { openTerminal } from "../workbench/dock.ts";
import { useProjectStore } from "../stores/project.ts";
import { toast } from "sonner";

export function connectAgent(connectorId: string): void {
  if (!useProjectStore.getState().current) {
    toast.info(tNow("agents.loginNeedsProject", { cmd: agentLoginCommand(connectorId) }));
    return;
  }
  openTerminal({
    label: tNow("agents.loginTerminal", { name: agentName(connectorId) }),
    initialCommand: agentLoginCommand(connectorId),
    loginFor: connectorId,
  });
}
