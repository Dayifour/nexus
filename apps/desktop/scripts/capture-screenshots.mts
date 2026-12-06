// Captures d'écran du README (docs/screenshots), prises sur l'application compilée avec un projet de démonstration.
// Prérequis : `pnpm exec electron-forge package`, un serveur X (xvfb-run -a) et les CLI d'agents installées (détection
// réelle). Aucune session n'est lancée : seuls les dialogues et vues sont photographiés.
// Usage : xvfb-run -a node scripts/capture-screenshots.mts [dossier de sortie] [fr|en]
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, type Page } from "playwright";

delete process.env.ELECTRON_RUN_AS_NODE;

const appDir = fileURLToPath(new URL("..", import.meta.url));
const outDir = process.argv[2] ?? join(appDir, "..", "..", "docs", "screenshots");
const lang = process.argv[3] === "en" ? "en" : "fr";
const fr = lang === "fr";
const dataDir = mkdtempSync(join(tmpdir(), "nexus-shots-"));
// Chemin court et neutre : il apparaît dans l'en-tête du terminal.
const projectDir = join(tmpdir(), "taskflow");
rmSync(projectDir, { recursive: true, force: true });

const files: Record<string, string> = {
  "README.md": "# TaskFlow\n\nGestionnaire de tâches : API Express + client React.\n",
  ".gitignore": "node_modules\ndist\n.env\n",
  ".env.example": "DATABASE_URL=mongodb://localhost:27017/taskflow\nJWT_SECRET=change-me\n",
  "package.json": JSON.stringify({ name: "taskflow", private: true, workspaces: ["client", "server"] }, null, 2) + "\n",
  "client/index.html": '<!doctype html>\n<div id="root"></div>\n<script type="module" src="/src/main.tsx"></script>\n',
  "client/package.json": JSON.stringify({ name: "client", private: true }, null, 2) + "\n",
  "client/vite.config.ts": 'import { defineConfig } from "vite";\nexport default defineConfig({});\n',
  "client/src/main.tsx": 'import { createRoot } from "react-dom/client";\nimport { App } from "./App.tsx";\n\ncreateRoot(document.getElementById("root")!).render(<App />);\n',
  "client/src/App.tsx": 'import { TaskList } from "./components/TaskList.tsx";\n\nexport function App() {\n  return <TaskList />;\n}\n',
  "client/src/api.ts": 'export const api = (path: string) => fetch(`/api${path}`).then((r) => r.json());\n',
  "client/src/styles.css": "body {\n  font-family: system-ui, sans-serif;\n}\n",
  "client/src/components/TaskList.tsx": "export function TaskList() {\n  return <ul />;\n}\n",
  "client/src/pages/Login.tsx": "export function Login() {\n  return <form />;\n}\n",
  "server/package.json": JSON.stringify({ name: "server", private: true }, null, 2) + "\n",
  "server/tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, module: "nodenext" } }, null, 2) + "\n",
  "server/src/index.ts": 'import express from "express";\nimport { authRouter } from "./routes/auth.ts";\n\nconst app = express();\napp.use(express.json());\napp.use("/api/auth", authRouter);\napp.listen(3000);\n',
  "server/src/models/User.ts": "export const User = {} as any;\n",
  "server/src/middleware/auth.ts": 'import jwt from "jsonwebtoken";\n\nexport const signToken = (payload: object) => jwt.sign(payload, process.env.JWT_SECRET!, { expiresIn: "7d" });\n',
  "server/src/routes/tasks.ts": 'import { Router } from "express";\n\nexport const tasksRouter = Router();\n',
  "server/src/routes/auth.ts": `import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { User } from "../models/User.ts";
import { signToken } from "../middleware/auth.ts";

export const authRouter = Router();

const credentials = z.object({
  email: z.string().email(),
  password: z.string().min(8, "8 caractères minimum"),
});

authRouter.post("/register", async (req, res) => {
  const parsed = credentials.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message });
  }

  const { email, password } = parsed.data;
  if (await User.exists({ email })) {
    return res.status(409).json({ error: "Cet e-mail est déjà utilisé" });
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await User.create({ email, passwordHash });
  res.status(201).json({ token: signToken({ sub: user.id, email }) });
});

authRouter.post("/login", async (req, res) => {
  const parsed = credentials.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Identifiants invalides" });
  }

  const { email, password } = parsed.data;
  const user = await User.findOne({ email });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: "Identifiants invalides" });
  }
  res.json({ token: signToken({ sub: user.id, email }) });
});
`,
};

function writeProject(): void {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(projectDir, rel)), { recursive: true });
    writeFileSync(join(projectDir, rel), content);
  }
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: projectDir,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "TaskFlow",
        GIT_AUTHOR_EMAIL: "dev@example.com",
        GIT_COMMITTER_NAME: "TaskFlow",
        GIT_COMMITTER_EMAIL: "dev@example.com",
      },
    });
  git("init", "-q", "-b", "main");
  const commit = (msg: string, paths: string[]) => {
    git("add", ...paths);
    git("commit", "-q", "-m", msg);
  };
  commit("chore: initialiser le monorepo TaskFlow", ["package.json", ".gitignore", "README.md", ".env.example"]);
  commit("feat(api): API Express pour les tâches", ["server/package.json", "server/tsconfig.json", "server/src/index.ts", "server/src/routes/tasks.ts", "server/src/models"]);
  commit("feat(client): SPA React avec liste de tâches", ["client"]);
  git("checkout", "-q", "-b", "feat/auth-jwt");
  commit("feat(auth): inscription, connexion et middleware JWT", ["server"]);
}

async function settle(page: Page, ms = 600): Promise<void> {
  await page.waitForTimeout(ms);
}

async function main(): Promise<void> {
  writeProject();
  mkdirSync(outDir, { recursive: true });
  const app = await electron.launch({
    args: [appDir, `--lang=${lang}`],
    cwd: appDir,
    env: { ...process.env, NEXUS_USER_DATA_DIR: join(dataDir, "userdata") },
  });
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("heading", { level: 1 }).waitFor();
  const shot = async (name: string) => {
    // Souris hors de tout élément survolable (pas de surlignage parasite).
    await page.mouse.move(1435, 895);
    await settle(page);
    await page.screenshot({ path: join(outDir, `${name}.png`) });
    console.log(`capture : ${name}`);
  };
  // Accueil une fois la détection des agents terminée.
  await page.getByTestId("welcome-agents").locator(".agent-status-list").waitFor({ timeout: 30_000 }).catch(() => {});
  await settle(page, 1500);
  await shot("welcome");

  // Ouverture du projet de démonstration.
  await page.getByRole("button", { name: fr ? "Saisir un chemin" : "Enter a path" }).click();
  const open = page.getByRole("dialog");
  await open.getByRole("textbox").first().fill(projectDir);
  await page.keyboard.press("Enter");
  await page.getByTestId("workbench").waitFor();
  const tree = page.getByTestId("explorer-tree");
  for (const dir of ["client", "src", "components", "pages"]) {
    await tree.getByRole("treeitem", { name: dir, exact: true }).first().click();
  }
  for (const dir of ["server"]) await tree.getByRole("treeitem", { name: dir, exact: true }).click();
  await tree.getByRole("treeitem", { name: "src", exact: true }).nth(1).click();
  for (const dir of ["middleware", "routes"]) await tree.getByRole("treeitem", { name: dir, exact: true }).click();
  await tree.getByRole("treeitem", { name: "TaskList.tsx" }).dblclick();
  await tree.getByRole("treeitem", { name: "auth.ts" }).nth(1).dblclick();
  await settle(page, 1500);

  // Terminal : invite neutre, historique Git du projet.
  await page.keyboard.press("Control+`");
  await settle(page, 2000);
  await page.keyboard.type("export PS1='\\[\\e[1;32m\\]dev@nexus\\[\\e[0m\\]:\\[\\e[1;34m\\]~/taskflow\\[\\e[0m\\]$ '\n");
  await settle(page, 400);
  await page.keyboard.press("Control+l");
  await settle(page, 600);
  await page.keyboard.type("git log --oneline --graph --decorate\n");
  await settle(page, 1200);
  // Focus dans le terminal : aucune sélection ni surlignage d'occurrences dans l'éditeur.
  await page.locator(".xterm-screen").first().click();
  await shot("workspace");

  // Réglages → Agents et CLI : détection réelle des agents installés.
  await page.keyboard.press("Control+Comma");
  const nav = page.getByRole("navigation", { name: fr ? "Réglages" : "Settings" });
  await nav.getByRole("button", { name: fr ? "Agents et CLI" : "Agents and CLIs" }).click();
  await page.locator(".settings-body").getByRole("table").waitFor();
  await page.keyboard.press("Control+j");
  await settle(page, 2500);
  await shot("agent-detection");
  await page.keyboard.press("Control+w");
  await page.keyboard.press("Control+j");

  // Nouvelle session en comparaison.
  await page.getByRole("button", { name: "Session", exact: true }).click();
  const session = page.getByRole("dialog");
  await session.getByRole("checkbox", { name: fr ? "Comparer plusieurs agents" : "Compare several agents" }).check();
  for (const name of ["Claude Code", "Codex CLI", "Hermes", "OpenCode"]) {
    const card = session.getByRole("checkbox", { name: new RegExp(name) }).or(session.getByRole("radio", { name: new RegExp(name) }));
    if ((await card.count()) > 0 && (await card.first().getAttribute("aria-checked")) !== "true") await card.first().click();
  }
  await session
    .getByRole("textbox", { name: fr ? "Consigne" : "Instruction" })
    .fill(
      fr
        ? "Ajoute la pagination à GET /api/tasks (paramètres page et limit, 20 par défaut) avec les tests Vitest correspondants."
        : "Add pagination to GET /api/tasks (page and limit parameters, 20 by default) with matching Vitest tests.",
    );
  await session.getByTestId("mode-sandboxed").click().catch(() => {});
  await session.locator(".modal-body").evaluate((el) => el.scrollTo(0, 0)).catch(() => {});
  await shot("compare-agents");
  await page.keyboard.press("Escape");
  await settle(page);

  // Nouvel orchestre.
  await page.getByRole("button", { name: fr ? "Orchestre" : "Orchestra", exact: true }).click();
  const orch = page.getByRole("dialog");
  await orch
    .getByLabel(fr ? "Objectif" : "Goal")
    .fill(
      fr
        ? "Ajouter l'authentification JWT : API de connexion, page de login React et tests de bout en bout"
        : "Add JWT authentication: login API, React login page and end-to-end tests",
    );
  for (const id of ["claude-cli", "codex-cli", "hermes-cli", "opencode-cli"]) {
    const m = orch.getByTestId(`orch-member-${id}`);
    if ((await m.count()) > 0 && (await m.getAttribute("aria-checked")) !== "true") await m.click();
  }
  await orch.getByTestId("orch-mode-supervised").click().catch(() => {});
  await orch.getByRole("radio", { name: fr ? "Je valide le plan" : "I approve the plan" }).click().catch(() => {});
  await orch.locator(".modal-body").evaluate((el) => el.scrollTo(0, 0)).catch(() => {});
  await shot("orchestra");
  await page.keyboard.press("Escape");

  await app.close();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
