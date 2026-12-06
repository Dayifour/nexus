// Origine de confiance : chemins Windows (« /C:/… » contre « C:\… »), traversée, autre protocole.
import assert from "node:assert/strict";
import test from "node:test";
import { isTrustedAppUrl } from "../src/main/trusted-url.ts";

test("Windows : le renderer empaqueté est reconnu (casse et séparateurs différents)", () => {
  const dir = "C:\\Users\\Dev\\AppData\\Local\\nexus\\resources\\app.asar\\.vite\\renderer\\main_window";
  const url = "file:///C:/Users/dev/AppData/Local/nexus/resources/app.asar/.vite/renderer/main_window/index.html";
  assert.equal(isTrustedAppUrl(url, undefined, dir, "win32"), true);
  assert.equal(isTrustedAppUrl("file:///C:/Windows/System32/x.html", undefined, dir, "win32"), false);
  assert.equal(
    isTrustedAppUrl(
      "file:///C:/Users/dev/AppData/Local/nexus/resources/app.asar/.vite/renderer/main_window_evil/x.html",
      undefined,
      dir,
      "win32",
    ),
    false,
    "dossier voisin au nom préfixé refusé",
  );
});

test("POSIX : renderer reconnu, traversée et dossier voisin refusés", () => {
  const dir = "/opt/nexus/resources/app.asar/.vite/renderer/main_window";
  assert.equal(isTrustedAppUrl(`file://${dir}/index.html`, undefined, dir, "linux"), true);
  assert.equal(isTrustedAppUrl(`file://${dir}/../../../../etc/passwd`, undefined, dir, "linux"), false);
  assert.equal(isTrustedAppUrl(`file://${dir}2/index.html`, undefined, dir, "linux"), false);
  assert.equal(isTrustedAppUrl(`file://${dir}/a%20b.html`, undefined, dir, "linux"), true);
});

test("développement : seule l'origine du serveur Vite ; aucun autre protocole", () => {
  assert.equal(isTrustedAppUrl("http://localhost:5173/x", "http://localhost:5173", "/r", "linux"), true);
  assert.equal(isTrustedAppUrl("http://localhost:5174/x", "http://localhost:5173", "/r", "linux"), false);
  assert.equal(isTrustedAppUrl("https://example.org/", undefined, "/r", "linux"), false);
  assert.equal(isTrustedAppUrl("not a url", undefined, "/r", "linux"), false);
});
