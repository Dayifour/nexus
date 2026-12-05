// PATH du shell de connexion (lancement depuis le Finder / un raccourci) : lecture réelle et fusion.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loginShellPath, mergePath } from "../src/shell-path.ts";

test("fusion : PATH du processus d'abord, ajouts du shell ensuite, sans doublon ni entrée relative", () => {
  assert.equal(mergePath("/usr/bin:/a:/bin", "/a:/b:rel"), "/usr/bin:/a:/bin:/b");
  assert.equal(mergePath("/usr/bin", undefined), "/usr/bin");
});

test("shell de connexion : PATH lu entre marqueurs malgré le bruit des fichiers de démarrage", async (t) => {
  if (process.platform === "win32") return t.skip("POSIX");
  const dir = mkdtempSync(join(tmpdir(), "nexus-shell-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = join(dir, "fakesh");
  // Faux shell : du bruit, puis exécute la commande reçue avec un PATH « de connexion ».
  writeFileSync(
    fake,
    `#!/bin/sh\necho "Bienvenue !"\nPATH=/opt/nvm/bin:/usr/local/bin:/usr/bin:/bin\nexport PATH\nexec /bin/sh -c "$2"\n`,
  );
  chmodSync(fake, 0o755);
  assert.equal(await loginShellPath({ SHELL: fake, HOME: dir }), "/opt/nvm/bin:/usr/local/bin:/usr/bin:/bin");
  assert.equal(await loginShellPath({ SHELL: join(dir, "absent") }), undefined);
  assert.equal(await loginShellPath({ SHELL: fake }, "win32"), undefined);
});

test("shell bloqué : délai respecté, aucun PATH", async (t) => {
  if (process.platform === "win32") return t.skip("POSIX");
  const dir = mkdtempSync(join(tmpdir(), "nexus-shell-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = join(dir, "hangsh");
  writeFileSync(fake, "#!/bin/sh\nsleep 30\n");
  chmodSync(fake, 0o755);
  const started = Date.now();
  assert.equal(await loginShellPath({ SHELL: fake, HOME: dir }, "linux", 800), undefined);
  assert.ok(Date.now() - started < 5000);
});
