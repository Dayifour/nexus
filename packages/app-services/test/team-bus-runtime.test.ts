// Bus de l'équipe : le relais MCP n'est jamais lancé avec le binaire de l'application (fusible RunAsNode coupé).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TeamBus } from "../src/team-bus.ts";

const handlers = {
  status: async () => "",
  send: async () => "",
  read: async () => "",
  ask: async () => "",
};
const id = { missionId: "m", taskId: "t", role: "Agent" };

test("sans Node disponible : bus non annoncé, aucun serveur MCP fourni", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nexus-bus-rt-"));
  const bus = new TeamBus(handlers as never, () => undefined);
  t.after(async () => {
    await bus.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await bus.start(dir);
  assert.equal(bus.available, false);
  assert.equal(bus.register(id as never), undefined);
});

test("avec Node : le relais est lancé par cet interpréteur, sans ELECTRON_RUN_AS_NODE", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "nexus-bus-rt-"));
  const bus = new TeamBus(handlers as never, () => "/usr/bin/node");
  t.after(async () => {
    await bus.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await bus.start(dir);
  assert.equal(bus.available, true);
  const spec = bus.register(id as never)!;
  assert.equal(spec.command, "/usr/bin/node");
  assert.equal(spec.env.ELECTRON_RUN_AS_NODE, undefined);
});

/** Relais MCP réel (script du bus) dont la question au chef reste en attente jusqu'à son abandon. */
async function pendingAsk(t: import("node:test").TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "nexus-bus-rt-"));
  let gone: AbortSignal | undefined;
  const asked = Promise.withResolvers<void>();
  const aborted = Promise.withResolvers<void>();
  const bus = new TeamBus(
    {
      ...handlers,
      ask: (_id, _q, signal) => {
        gone = signal;
        signal.addEventListener("abort", () => aborted.resolve(), { once: true });
        asked.resolve();
        return new Promise<string>(() => undefined); // le chef ne répond jamais
      },
    },
    () => process.execPath,
  );
  await bus.start(dir);
  const spec = bus.register(id)!;
  const relay = spawn(spec.command, spec.args, { env: { ...spec.env }, stdio: ["pipe", "pipe", "inherit"] });
  t.after(async () => {
    relay.kill();
    await bus.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let out = "";
  relay.stdout.on("data", (d) => (out += d));
  const send = (m: unknown) => relay.stdin.write(`${JSON.stringify(m)}\n`);
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
  send({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "ask_lead", arguments: { question: "Quel port ?" } },
  });
  await asked.promise;
  return { relay, send, aborted: aborted.promise, isAborted: () => gone?.aborted, output: () => out };
}

test("ask_lead annulée par le client MCP : Nexus abandonne la question, aucune réponse renvoyée", async (t) => {
  const p = await pendingAsk(t);
  assert.equal(p.isAborted(), false);
  p.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 2 } });
  await p.aborted;
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(!p.output().includes('"id":2'), "pas de réponse à une requête annulée");
});

test("ask_lead : l'agent s'arrête pendant l'attente → la question est abandonnée", async (t) => {
  const p = await pendingAsk(t);
  p.relay.kill();
  await p.aborted;
  assert.equal(p.isAborted(), true);
});
