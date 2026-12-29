import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const manifestPath = path.join(root, "assets", "data", "asset_manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

const paths = new Set();
function walk(obj) {
  if (!obj || typeof obj !== "object") return;
  if (typeof obj.path === "string") paths.add(obj.path);
  for (const v of Object.values(obj)) walk(v);
}
walk(manifest);

const missing = [];
const oversized = [];
const MAX_BYTES = 50 * 1024 * 1024;

for (const webPath of paths) {
  const diskPath = path.join(root, "assets", webPath.replace(/^\/+/, ""));
  if (!fs.existsSync(diskPath)) {
    missing.push(webPath);
    continue;
  }
  const sz = fs.statSync(diskPath).size;
  if (sz > MAX_BYTES) {
    oversized.push({ path: webPath, mb: (sz / 1024 / 1024).toFixed(2) });
  }
}

console.log(
  `[verify_manifest] Checked ${paths.size} unique manifest assets | missing=${missing.length} | >50MB=${oversized.length}`
);
if (missing.length > 0) {
  console.error("Missing assets:", missing);
  process.exit(1);
}
if (oversized.length > 0) {
  console.error("Oversized assets (>50MB):", oversized);
  process.exit(1);
}
