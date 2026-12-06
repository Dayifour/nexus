// Bus de l'équipe : le relais MCP n'est jamais lancé avec le binaire de l'application (fusible RunAsNode coupé).
import { test } from "node:test";
import assert from "node:assert/strict";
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
