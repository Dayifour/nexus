// Durcissement Electron (cahier maître §7, T-003). Le renderer est non fiable.
import { app, session, shell, type WebContents } from "electron";
import { isCatalogDocsUrl } from "../shared/agent-catalog.ts";
import { isTrustedAppUrl } from "./trusted-url.ts";

export { isTrustedAppUrl } from "./trusted-url.ts";

export function hardenApp(options: { devServerUrl: string | undefined; rendererDir: string }): void {
  // Sandbox Chromium pour tous les renderers, avant toute création de fenêtre.
  app.enableSandbox();

  app.on("web-contents-created", (_event, contents: WebContents) => {
    // Aucune nouvelle fenêtre. Seule exception : les pages de documentation des agents (liste fermée, comparaison
    // exacte), ouvertes dans le navigateur du système sur un clic explicite de l'utilisateur.
    contents.setWindowOpenHandler(({ url }) => {
      if (isCatalogDocsUrl(url)) void shell.openExternal(url).catch(() => {});
      return { action: "deny" };
    });
    contents.on("will-navigate", (event, url) => {
      if (!isTrustedAppUrl(url, options.devServerUrl, options.rendererDir)) event.preventDefault();
    });
    contents.on("will-redirect", (event, url) => {
      if (!isTrustedAppUrl(url, options.devServerUrl, options.rendererDir)) event.preventDefault();
    });
    contents.on("will-attach-webview", (event) => event.preventDefault());
  });

  void app.whenReady().then(() => {
    const ses = session.defaultSession;
    // Refus de toute permission (micro, caméra, notifications web, géolocalisation…) : l'interface n'en a besoin
    // d'aucune (les notifications système passent par le processus principal).
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    ses.setDevicePermissionHandler(() => false);
  });
}
