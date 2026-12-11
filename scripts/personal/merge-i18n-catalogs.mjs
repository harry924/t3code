// Personal: regenerate the GT catalogs while keeping upstream's key order and values, so the
// personal branch only adds or removes its own keys and upstream merges stop conflicting on them.
// Usage: node scripts/personal/merge-i18n-catalogs.mjs [upstream-ref]
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const ref = process.argv[2] ?? "upstream/main";
const root = new URL("../..", import.meta.url).pathname;
const APPS = ["apps/web", "apps/mobile", "apps/desktop"];
const DIR = "src/i18n/translations";

const upstreamCatalog = (app, file) => {
  try {
    const text = NodeChildProcess.execFileSync("git", ["show", `${ref}:${app}/${DIR}/${file}`], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return JSON.parse(text);
  } catch {
    return {};
  }
};

for (const app of APPS) {
  const appDir = NodePath.join(root, app);
  NodeChildProcess.execFileSync(process.execPath, ["node_modules/gt/bin/main.js", "generate"], {
    cwd: appDir,
    stdio: "ignore",
  });
  for (const file of NodeFS.readdirSync(NodePath.join(appDir, DIR)).filter((name) =>
    name.endsWith(".json"),
  )) {
    const path = NodePath.join(appDir, DIR, file);
    const generated = JSON.parse(NodeFS.readFileSync(path, "utf8"));
    const base = upstreamCatalog(app, file);
    const merged = {};
    for (const key of Object.keys(base)) if (key in generated) merged[key] = base[key];
    for (const [key, value] of Object.entries(generated)) if (!(key in merged)) merged[key] = value;
    NodeFS.writeFileSync(path, `${JSON.stringify(merged, null, 2)}\n`);
  }
}
