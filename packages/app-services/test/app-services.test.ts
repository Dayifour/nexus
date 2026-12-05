// Intégration de bout en bout (sans Electron) : handlers IPC -> services -> domaine, worktrees Git réels,
// fausse CLI agent qui écrit dans son dossier de travail. Chaque réponse est validée par le contrat IPC.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ipcChannels, type IpcChannel, type IpcRequest, type IpcResponse } from "@nexus/contracts";
import { GenericCliConnector } from "@nexus/connectors";
import type { Cipher } from "@nexus/secrets";
import type { SandboxCapabilities } from "@nexus/sandbox";
import { AppServices, createAppHandlers, ExposedError } from "../src/index.ts";

const NODE_DIR = dirname(process.execPath);

function cipher(): Cipher {
  const key = randomBytes(32);
  return {
    backend: "test-aes-gcm",
    isSecure: true,
    encrypt: (p) => {
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, iv);
      const b = Buffer.concat([c.update(p, "utf8"), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), b]);
    },
    decrypt: (b) => {
      const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
    },
  };
}

const NO_SANDBOX: SandboxCapabilities = {
  platform: "linux",
  bwrap: false,
  pidNamespace: true,
  seccomp: false,
  cgroups: false,
  reasons: ["test"],
};

async function setup(
  t: TestContext,
  dialogs: { save?: string; open?: string; confirm?: (message: string, detail?: string) => Promise<boolean> } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "nexus-app-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  const home = join(root, "home");
  mkdirSync(repo);
  mkdirSync(home);
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: repo,
      env: { PATH: process.env.PATH ?? "/usr/bin", HOME: home, GIT_CONFIG_NOSYSTEM: "1" },
    });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.invalid");
  git("config", "user.name", "Test");
  writeFileSync(join(repo, "README.md"), "# Stock\n");
  writeFileSync(join(repo, ".env"), "FIXTURE_ENV=1\n");
  writeFileSync(join(repo, ".npmrc"), "//r/:_authToken=FIXTURE\n");
  git("add", "README.md");
  git("commit", "-q", "-m", "init");

  // Fausse CLI agent : lit le prompt sur stdin et écrit un fichier dans son dossier de travail.
  const bin = join(root, "bin");
  mkdirSync(bin);
  writeFileSync(
    join(bin, "fakeagent"),
    `#!/usr/bin/env node\nconst fs=require('fs');if(process.argv[2]==='--version'){console.log('fakeagent 1.2.3');process.exit(0)}\nconst p=fs.readFileSync(0,'utf8');fs.mkdirSync('backend',{recursive:true});fs.writeFileSync('backend/api.js','// '+p.split('\\n')[0]+'\\n');console.log('écrit backend/api.js');\n`,
  );
  chmodSync(join(bin, "fakeagent"), 0o755);
  const fake = new GenericCliConnector(
    {
      signature: {
        connectorId: "fake-agent",
        displayName: "Fake",
        binaryNames: ["fakeagent"],
        versionArgs: ["--version"],
        versionPattern: /(\d+\.\d+\.\d+)/,
        probeTimeoutMs: 3000,
        agent: true,
      },
      args: [],
      promptVia: "stdin",
    },
    { probeContext: { pathEnv: `${bin}:${NODE_DIR}:/usr/bin:/bin` }, baseEnv: { PATH: `${NODE_DIR}:/usr/bin:/bin` } },
  );
  await fake.probe();
  // Agent lent : sert à annuler une exécution en cours.
  writeFileSync(
    join(bin, "slowagent"),
    `#!/bin/sh\n[ "$1" = --version ] && { echo slowagent 1.0.0; exit 0; }\nexec sleep 60\n`,
  );
  chmodSync(join(bin, "slowagent"), 0o755);
  const slow = new GenericCliConnector(
    {
      signature: {
        connectorId: "slow-agent",
        displayName: "Slow",
        binaryNames: ["slowagent"],
        versionArgs: ["--version"],
        versionPattern: /(\d+\.\d+\.\d+)/,
        probeTimeoutMs: 3000,
        agent: true,
      },
      args: [],
      promptVia: "stdin",
    },
    { probeContext: { pathEnv: `${bin}:${NODE_DIR}:/usr/bin:/bin` }, baseEnv: { PATH: `${NODE_DIR}:/usr/bin:/bin` } },
  );
  await slow.probe();

  const events: string[] = [];
  const svc = await AppServices.open({
    userDataDir: join(root, "userdata"),
    cipher: cipher(),
    pathEnv: `${bin}:${process.env.PATH ?? "/usr/bin:/bin"}`,
    home,
    sandboxCapabilities: NO_SANDBOX,
    extraConnectors: [fake, slow],
    push: (e) => events.push(e.type === "run" ? `run:${e.event.kind}` : e.type === "domain" ? e.eventType : e.type),
    pickSavePath: async () => dialogs.save ?? null,
    pickOpenPath: async () => dialogs.open ?? null,
    ...(dialogs.confirm && { confirm: dialogs.confirm }),
  });
  t.after(() => svc.close());
  const handlers = createAppHandlers(svc, {
    appVersion: "0.1.0",
    electron: "44",
    node: process.versions.node,
    platform: "linux",
  });
  /** Appel validé par le contrat (requête ET réponse), comme le ferait le dispatcher du main. */
  const call = async <C extends IpcChannel>(channel: C, payload: IpcRequest<C>): Promise<IpcResponse<C>> => {
    const spec = ipcChannels[channel];
    const req = spec.request.parse(payload);
    const h = handlers[channel] as ((r: unknown) => unknown) | undefined;
    assert.ok(h, `handler manquant : ${channel}`);
    const res = await h(req);
    return spec.response.parse(res) as IpcResponse<C>;
  };
  return { root, repo, svc, call, events };
}

async function until(pred: () => Promise<boolean>, ms = 15_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await pred()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("délai dépassé");
}

test("tous les canaux du contrat ont un handler", async (t) => {
  const { svc } = await setup(t);
  const handlers = createAppHandlers(svc, { appVersion: "x", electron: "x", node: "x", platform: "linux" });
  const missing = (Object.keys(ipcChannels) as IpcChannel[]).filter((c) => !handlers[c]);
  assert.deepEqual(missing, []);
});

test("parcours UC-02 complet : projet, session avec validation dans un worktree isolé, revue, diff, événements", async (t) => {
  const { repo, call, events } = await setup(t);
  const caps = await call("app.capabilities", {});
  assert.equal(caps.secrets.available, true);
  assert.equal(caps.sandbox.usable, false, "capacités honnêtes : pas de sandbox simulée");
  const inventory = await call("agents.inventory", {});
  assert.equal(inventory.find((p) => p.connectorId === "fake-agent")?.version, "1.2.3");

  const project = await call("projects.create", { name: "Stock", rootPath: repo });
  const task = await call("sessions.start", {
    projectId: project.projectId,
    connectorId: "fake-agent",
    prompt: "API produits\nCRUD",
    mode: "supervised",
  });
  const session = async () =>
    (await call("sessions.list", { projectId: project.projectId })).find((s) => s.taskId === task.taskId);
  await until(async () => (await session())?.status === "waiting_review");
  assert.equal((await session())?.prompt, "API produits\nCRUD", "consigne initiale servie avec la session");

  // ADR-008 : le dépôt principal n'est pas modifié ; le travail est dans le worktree de la tâche.
  assert.equal(existsSync(join(repo, "backend", "api.js")), false, "aucune écriture dans le dépôt principal");
  const diff = await call("tasks.diff", { taskId: task.taskId });
  const outputs = await call("tasks.events", { taskId: task.taskId, afterSequence: 0 });
  assert.ok(outputs.some((e) => e.event.kind === "output" && e.event.text.includes("backend/api.js")));
  assert.ok(
    events.includes("run:output") && events.includes("task.status_changed"),
    "événements poussés vers l'interface",
  );
  assert.deepEqual(
    diff.files.map((f) => [f.path, f.status]),
    [["backend/api.js", "added"]],
    "la revue voit le fichier créé par l'agent",
  );
  assert.match(diff.unified, /API produits/);
  assert.deepEqual(diff.secretFindings, []);
  assert.equal(existsSync(join(repo, "backend")), false, "toujours rien dans le dépôt principal après la revue");

  const reviewed = await call("tasks.review", { taskId: task.taskId, decision: "approve" });
  assert.equal(reviewed.status, "completed");
  // Accepter intègre le travail dans le projet (merge --no-ff confirmé), puis supprime la copie isolée.
  assert.equal(existsSync(join(repo, "backend", "api.js")), true, "travail accepté intégré au projet");
  assert.equal((await call("sessions.list", { projectId: project.projectId }))[0]?.workspacePath, repo);
  await assert.rejects(call("tasks.review", { taskId: task.taskId, decision: "approve" }), /attend pas de revue/);
  const usage = await call("usage.summary", { projectId: project.projectId });
  assert.equal(usage.source, "unavailable", "CLI générique sans compteur : indisponible, jamais 0 inventé (AC-10)");
});

test("session isolée dans un projet non Git : refus explicite (ADR-008)", async (t) => {
  const { root, call } = await setup(t);
  const plain = join(root, "plain");
  mkdirSync(plain);
  const project = await call("projects.create", { name: "Plain", rootPath: plain });
  await assert.rejects(
    call("sessions.start", {
      projectId: project.projectId,
      connectorId: "fake-agent",
      prompt: "x",
      mode: "supervised",
    }),
    (e: unknown) => e instanceof ExposedError && e.code === "invalid_request",
  );
  assert.deepEqual(await call("sessions.list", { projectId: project.projectId }), []);
  assert.equal(existsSync(join(plain, "backend")), false);
});

test("fichiers : traversée refusée, identifiants jamais servis, .env servi par défaut puis protégé (D-4)", async (t) => {
  const { repo, call } = await setup(t);
  const project = await call("projects.create", { name: "Stock", rootPath: repo });
  const list = await call("files.list", { projectId: project.projectId, dir: "" });
  assert.equal(list.find((f) => f.name === ".npmrc")?.protected, true);
  assert.equal(list.find((f) => f.name === ".env")?.protected, false);
  await assert.rejects(
    call("files.read", { projectId: project.projectId, path: ".npmrc" }),
    (e: unknown) => e instanceof ExposedError && e.code === "policy_denied",
  );
  assert.match((await call("files.read", { projectId: project.projectId, path: ".env" })).content, /FIXTURE_ENV/);
  await call("projects.setEnvProtection", { projectId: project.projectId, protect: true });
  await assert.rejects(
    call("files.read", { projectId: project.projectId, path: ".env" }),
    (e: unknown) => e instanceof ExposedError && e.code === "policy_denied",
  );
  assert.throws(
    () => ipcChannels["files.read"].request.parse({ projectId: project.projectId, path: "../etc/passwd" }),
    "traversée refusée dès le contrat",
  );
  await call("files.write", { projectId: project.projectId, path: "docs/notes.md", content: "ok" });
  assert.equal(readFileSync(join(repo, "docs", "notes.md"), "utf8"), "ok");
});

test("secrets : valeur jamais renvoyée ; statut Git servi", async (t) => {
  const { repo, call } = await setup(t);
  const meta = await call("secrets.set", {
    ref: "openai:main",
    label: "OpenAI",
    purposes: ["connector:openai-api"],
    value: "fixture-value-not-real-123456",
  });
  assert.ok(!JSON.stringify(meta).includes("fixture-value"));
  assert.ok(!JSON.stringify(await call("secrets.list", {})).includes("fixture-value"));
  const project = await call("projects.create", { name: "Stock", rootPath: repo });
  const status = await call("git.status", { projectId: project.projectId });
  assert.equal(status.available, true);
  assert.equal(status.branch, "main");
});

test("FR-025 via IPC : export vers le chemin choisi (0600), annulation sans écriture, import refusé en double", async (t) => {
  const out = join(mkdtempSync(join(tmpdir(), "nexus-export-")), "projet.nexus.json");
  t.after(() => rmSync(dirname(out), { recursive: true, force: true }));
  const { repo, call } = await setup(t, { save: out, open: out });
  const project = await call("projects.create", { name: "Stock", rootPath: repo });
  const r = await call("projects.export", { projectId: project.projectId });
  assert.equal(r.path, out);
  assert.equal((await import("node:fs")).statSync(out).mode & 0o777, 0o600);
  assert.match(readFileSync(out, "utf8"), /nexus-project-archive/);
  await assert.rejects(
    call("projects.import", {}),
    (e: unknown) => e instanceof ExposedError && e.code === "conflict",
    "déjà présent dans cette base",
  );
  const cancelled = await setup(t);
  const p2 = await cancelled.call("projects.create", { name: "Autre", rootPath: cancelled.repo });
  assert.deepEqual(await cancelled.call("projects.export", { projectId: p2.projectId }), { path: null, events: 1 });
});

test("projects.get : projet servi par identifiant, inconnu refusé", async (t) => {
  const { repo, call } = await setup(t);
  const p = await call("projects.create", { name: "Stock", rootPath: repo });
  const got = await call("projects.get", { projectId: p.projectId });
  assert.equal(got.name, "Stock");
  await assert.rejects(call("projects.get", { projectId: randomUUID() }));
});

test("secrets.delete : le secret disparaît du coffre, sa valeur n'est jamais renvoyée", async (t) => {
  const { call } = await setup(t);
  await call("secrets.set", {
    ref: "openai:main",
    label: "OpenAI",
    purposes: ["connector:openai-api"],
    value: "fixture-value-not-real-123456",
  });
  assert.ok((await call("secrets.list", {})).some((x) => x.ref === "openai:main"));
  await call("secrets.delete", { ref: "openai:main" });
  assert.ok(!(await call("secrets.list", {})).some((x) => x.ref === "openai:main"));
});

test("tasks.cancel : exécution en cours annulée ; sans exécution active, refus explicite", async (t) => {
  const { repo, call } = await setup(t);
  const project = await call("projects.create", { name: "Stock", rootPath: repo });
  const task = await call("sessions.start", {
    projectId: project.projectId,
    connectorId: "slow-agent",
    prompt: "Travail long",
    mode: "supervised",
  });
  const status = async () =>
    (await call("sessions.list", { projectId: project.projectId })).find((s) => s.taskId === task.taskId)?.status;
  await until(async () => (await status()) === "running");
  await call("tasks.cancel", { taskId: task.taskId });
  await until(async () => (await status()) === "cancelled");
  await assert.rejects(call("tasks.cancel", { taskId: task.taskId }), /Aucune exécution active/);
});

test("git.pushNow : confirmation native du processus principal ; refusée = rien n'est envoyé", async (t) => {
  const asked: Array<[string, string | undefined]> = [];
  const { repo, call } = await setup(t, {
    confirm: async (message, detail) => {
      asked.push([message, detail]);
      return false;
    },
  });
  // Remote https jamais contacté : le refus intervient avant tout accès réseau.
  execFileSync("git", ["remote", "add", "origin", "https://example.invalid/stock.git"], { cwd: repo });
  const project = await call("projects.create", { name: "Stock", rootPath: repo });
  const refused = await call("git.pushNow", { projectId: project.projectId, branch: "main", remote: "origin" });
  assert.deepEqual(refused, { ok: false, blockedReasons: [], cancelled: true });
  assert.equal(asked.length, 1, "une seule confirmation, demandée par le processus principal");
  assert.match(asked[0]![1] ?? "", /main/, "le détail présente le plan exact (branche)");
});

test("mode autonome : l'onglet Changements montre ce que l'agent a écrit dans le projet depuis le lancement", async (t) => {
  const { repo, call } = await setup(t);
  // Modification de l'utilisateur antérieure à la session : jamais attribuée à l'agent.
  writeFileSync(join(repo, "README.md"), "# Stock\nnote locale\n");
  const project = await call("projects.create", { name: "Stock", rootPath: repo });
  const task = await call("sessions.start", {
    projectId: project.projectId,
    connectorId: "fake-agent",
    prompt: "API produits",
    mode: "autonomous",
  });
  const status = async () =>
    (await call("sessions.list", { projectId: project.projectId })).find((s) => s.taskId === task.taskId)?.status;
  await until(async () => (await status()) === "completed");
  assert.equal(existsSync(join(repo, "backend", "api.js")), true, "autonome : écrit dans le projet lui-même");
  const diff = await call("tasks.diff", { taskId: task.taskId });
  assert.deepEqual(
    diff.files.map((f) => [f.path, f.status]),
    [["backend/api.js", "added"]],
  );
  assert.match(diff.unified, /API produits/);
  const gitStatus = execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" });
  assert.match(gitStatus, /^ M README.md$/m, "l'index de l'utilisateur n'est pas touché");
  assert.doesNotMatch(gitStatus, /^A/m);

  // Agent sans journal lisible par Nexus : conversation non prise en charge (le terminal reste la vue).
  assert.deepEqual(await call("tasks.conversation", { taskId: task.taskId }), {
    supported: false,
    items: [],
    truncated: false,
  });
});

test("Changements d'une session sans suivi (projet non Git) : message explicite", async (t) => {
  const { root, call } = await setup(t);
  const plain = join(root, "plain2");
  mkdirSync(plain);
  const project = await call("projects.create", { name: "Plain", rootPath: plain });
  const task = await call("sessions.start", {
    projectId: project.projectId,
    connectorId: "fake-agent",
    prompt: "x",
    mode: "autonomous",
  });
  const status = async () =>
    (await call("sessions.list", { projectId: project.projectId })).find((s) => s.taskId === task.taskId)?.status;
  await until(async () => (await status()) === "completed");
  await assert.rejects(call("tasks.diff", { taskId: task.taskId }), /dépôt Git/);
});
