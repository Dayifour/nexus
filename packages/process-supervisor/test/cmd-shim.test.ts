// Lanceurs npm `.cmd` (Windows) : contenu généré par cmd-shim (npm 10/11), chemins factices.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCmdShim, resolveCmdShim } from "../src/index.ts";

const HEAD = [
  "@ECHO off",
  "GOTO start",
  ":find_dp0",
  "SET dp0=%~dp0",
  "EXIT /b",
  ":start",
  "SETLOCAL",
  "CALL :find_dp0",
  "",
].join("\r\n");
const NODE_SHIM = `${HEAD}\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@google\\gemini-cli\\bundle\\gemini.js" %*\r\n`;
const EXE_SHIM = `${HEAD}\r\n"%dp0%\\node_modules\\opencode-ai\\bin\\opencode.exe"   %*\r\n`;
const SHIM = "C:\\Users\\dev\\AppData\\Roaming\\npm\\gemini.cmd";
const NODE = "C:\\Program Files\\nodejs\\node.exe";

test("lanceur npm vers un script Node : node + script, sans shell", () => {
  assert.deepEqual(parseCmdShim(NODE_SHIM), {
    interpreter: true,
    relTarget: "node_modules\\@google\\gemini-cli\\bundle\\gemini.js",
  });
  assert.deepEqual(
    resolveCmdShim(
      SHIM,
      () => NODE,
      () => NODE_SHIM,
    ),
    {
      file: NODE,
      prefixArgs: ["C:\\Users\\dev\\AppData\\Roaming\\npm\\node_modules\\@google\\gemini-cli\\bundle\\gemini.js"],
    },
  );
});

test("lanceur npm vers un exécutable natif : l'exécutable lui-même", () => {
  assert.deepEqual(
    resolveCmdShim(
      "C:\\npm\\opencode.cmd",
      () => NODE,
      () => EXE_SHIM,
    ),
    { file: "C:\\npm\\node_modules\\opencode-ai\\bin\\opencode.exe", prefixArgs: [] },
  );
});

test("lanceur inconnu, cible hors du dossier ou Node introuvable : jamais exécuté", () => {
  assert.equal(parseCmdShim("@echo off\r\ncall something.exe %1\r\n"), undefined);
  const escape = `${HEAD}\r\n"%_prog%"  "%dp0%\\..\\..\\evil.js" %*\r\n`;
  assert.equal(
    resolveCmdShim(
      SHIM,
      () => NODE,
      () => escape,
    ),
    undefined,
  );
  assert.equal(
    resolveCmdShim(
      SHIM,
      () => undefined,
      () => NODE_SHIM,
    ),
    undefined,
  );
  assert.equal(
    resolveCmdShim(
      SHIM,
      () => NODE,
      () => {
        throw new Error("illisible");
      },
    ),
    undefined,
  );
});
