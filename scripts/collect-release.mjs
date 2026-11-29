import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const [platform, arch] = process.argv.slice(2);
if (!platform || !arch) {
  throw new Error("Usage: node scripts/collect-release.mjs <macos|windows> <aarch64|x86_64>");
}

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const version = pkg.version;
const outDir = resolve("release-packages");
mkdirSync(outDir, { recursive: true });

function findSingleFile(dir, ext) {
  const entries = readdirSync(dir).filter(
    (name) => name.toLowerCase().endsWith(ext) && statSync(join(dir, name)).isFile()
  );
  if (entries.length === 0) {
    throw new Error(`No *${ext} bundle found in ${dir}`);
  }
  return join(dir, entries[0]);
}

if (platform === "macos") {
  const dmgDir = resolve("src-tauri/target/release/bundle/dmg");
  const src = findSingleFile(dmgDir, ".dmg");
  const destName = `Wisper-${version}-macos-${arch}.dmg`;
  copyFileSync(src, join(outDir, destName));
  console.log(`Collected ${destName} from ${src}`);
} else if (platform === "windows") {
  const nsisDir = resolve("src-tauri/target/release/bundle/nsis");
  const src = findSingleFile(nsisDir, ".exe");
  const destName = `Wisper-${version}-windows-${arch}.exe`;
  copyFileSync(src, join(outDir, destName));
  console.log(`Collected ${destName} from ${src}`);
} else {
  throw new Error(`Unsupported platform: ${platform}`);
}
