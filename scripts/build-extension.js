const fs = require("node:fs");
const path = require("node:path");

const targets = ["chromium", "firefox"];
const [target, ...extraArgs] = process.argv.slice(2);
if (extraArgs.length || (target !== "all" && !targets.includes(target))) {
  console.error("Usage: node scripts/build-extension.js <chromium|firefox|all>");
  process.exit(1);
}

const root = path.resolve(__dirname, "..");
const dist = path.join(root, "dist");

for (const browser of target === "all" ? targets : [target]) {
  const outDir = path.join(dist, browser);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  for (const folder of ["src", "popup", "icons"]) {
    fs.cpSync(path.join(root, folder), path.join(outDir, folder), { recursive: true });
  }
  for (const file of ["README.md", "LICENSE"]) {
    fs.copyFileSync(path.join(root, file), path.join(outDir, file));
  }
  fs.copyFileSync(path.join(root, `manifest.${browser}.json`), path.join(outDir, "manifest.json"));
  console.log(`Built ${browser} extension at ${outDir}`);
}
