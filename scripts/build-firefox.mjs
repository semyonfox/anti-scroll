// firefox runs MV3 backgrounds as event pages and chromium rejects the keys
// firefox needs, so the firefox build is manifest.json plus these overrides
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist", "firefox");
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));

manifest.background = { scripts: ["src/shared.js", "src/background.js"] };
manifest.browser_specific_settings = {
  gecko: {
    id: "anti-scroll@example.invalid",
    strict_min_version: "142.0",
    data_collection_permissions: { required: ["none"] },
  },
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const dir of ["src", "gate", "popup", "fonts"]) {
  cpSync(join(root, dir), join(out, dir), { recursive: true });
}
writeFileSync(join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`firefox build written to ${out}`);
