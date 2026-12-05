// Génère les PNG de l'icône de l'application à partir de assets/icon.svg (Electron piloté par Playwright, comme les
// tests E2E ; aucun outil externe). Usage, depuis apps/desktop :
//   xvfb-run -a node scripts/render-icon.mjs      (ou `node scripts/render-icon.mjs` avec un affichage)
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright";

const assets = join(dirname(fileURLToPath(import.meta.url)), "..", "assets");
const svg = readFileSync(join(assets, "icon.svg"), "utf8");
const SIZES = [16, 32, 48, 64, 128, 256, 512, 1024];

// Application Electron minimale : une fenêtre vide où l'icône est dessinée puis capturée.
const host = mkdtempSync(join(tmpdir(), "nexus-icon-"));
writeFileSync(
  join(host, "main.cjs"),
  `const { app, BrowserWindow } = require("electron");
app.whenReady().then(() => new BrowserWindow({ width: 1100, height: 1100, frame: false, transparent: true }).loadURL("about:blank"));`,
);
const app = await electron.launch({ args: [join(host, "main.cjs")] });
try {
  const page = await app.firstWindow();
  for (const size of SIZES) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${svg.replace(
        'width="1024" height="1024"',
        `width="${size}" height="${size}"`,
      )}</body></html>`,
    );
    const name = size === 1024 ? "icon.png" : `icon-${size}.png`;
    await page.screenshot({ path: join(assets, name), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    console.log(`icône ${size}px : ${name}`);
  }
} finally {
  await app.close();
  rmSync(host, { recursive: true, force: true });
}

const png = (size) => readFileSync(join(assets, size === 1024 ? "icon.png" : `icon-${size}.png`));

// Windows (.ico) : en-tête, répertoire, puis les PNG tels quels (format accepté depuis Windows Vista).
const icoSizes = [16, 32, 48, 64, 128, 256];
const icoHeader = Buffer.alloc(6 + 16 * icoSizes.length);
icoHeader.writeUInt16LE(0, 0);
icoHeader.writeUInt16LE(1, 2);
icoHeader.writeUInt16LE(icoSizes.length, 4);
let offset = icoHeader.length;
const icoImages = icoSizes.map((size, i) => {
  const data = png(size);
  const e = 6 + 16 * i;
  icoHeader.writeUInt8(size >= 256 ? 0 : size, e);
  icoHeader.writeUInt8(size >= 256 ? 0 : size, e + 1);
  icoHeader.writeUInt16LE(1, e + 4);
  icoHeader.writeUInt16LE(32, e + 6);
  icoHeader.writeUInt32LE(data.length, e + 8);
  icoHeader.writeUInt32LE(offset, e + 12);
  offset += data.length;
  return data;
});
writeFileSync(join(assets, "icon.ico"), Buffer.concat([icoHeader, ...icoImages]));

// macOS (.icns) : blocs « type + longueur » contenant directement les PNG.
const icnsTypes = [
  ["icp4", 16],
  ["icp5", 32],
  ["icp6", 64],
  ["ic07", 128],
  ["ic08", 256],
  ["ic09", 512],
  ["ic10", 1024],
];
const chunks = icnsTypes.map(([type, size]) => {
  const data = png(size);
  const head = Buffer.alloc(8);
  head.write(type, 0, "ascii");
  head.writeUInt32BE(data.length + 8, 4);
  return Buffer.concat([head, data]);
});
const icnsHead = Buffer.alloc(8);
icnsHead.write("icns", 0, "ascii");
icnsHead.writeUInt32BE(8 + chunks.reduce((n, c) => n + c.length, 0), 4);
writeFileSync(join(assets, "icon.icns"), Buffer.concat([icnsHead, ...chunks]));
console.log("icon.ico et icon.icns écrits");
