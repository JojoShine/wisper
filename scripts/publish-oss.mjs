import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const directory = resolve(process.argv[2] || "release-packages");
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const tauriConf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));

if (pkg.version !== tauriConf.version) {
  throw new Error(`Version mismatch: package.json=${pkg.version}, tauri.conf.json=${tauriConf.version}`);
}

const version = pkg.version;
const ossPrefix = (process.env.OSS_PREFIX || "Download/wisper/releases").replace(/^\/+|\/+$/g, "");
const requiredEnv = [
  "OSS_REGION",
  "OSS_BUCKET",
  "OSS_ENDPOINT",
  "OSS_ACCESS_KEY_ID",
  "OSS_ACCESS_KEY_SECRET",
];
for (const key of requiredEnv) {
  if (!process.env[key]?.trim()) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
}

const rawEndpoint = new URL(process.env.OSS_ENDPOINT);
const defaultPublicOrigin = rawEndpoint.hostname.startsWith(`${process.env.OSS_BUCKET}.`)
  ? rawEndpoint.origin
  : `${rawEndpoint.protocol}//${process.env.OSS_BUCKET}.${rawEndpoint.hostname}`;
const downloadOrigin = (process.env.DOWNLOAD_ORIGIN?.trim() || defaultPublicOrigin).replace(/\/+$/, "");
const publicRead = process.env.OSS_PUBLIC_READ !== "false";

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

const candidates = [
  { platform: "macos", arch: "aarch64", filename: `Wisper-${version}-macos-aarch64.dmg` },
  { platform: "macos", arch: "x86_64", filename: `Wisper-${version}-macos-x86_64.dmg` },
  { platform: "windows", arch: "x86_64", filename: `Wisper-${version}-windows-x86_64.exe` },
];

const assets = [];
for (const item of candidates) {
  const full = join(directory, item.filename);
  if (!existsSync(full)) {
    throw new Error(`Missing expected release package: ${full}`);
  }
  const bytes = readFileSync(full);
  const objectKey = `${ossPrefix}/${version}/${item.filename}`;
  assets.push({
    platform: item.platform,
    arch: item.arch,
    filename: item.filename,
    url: `${downloadOrigin}/${objectKey}`,
    size: bytes.length,
    sha256: sha256(bytes),
  });
}

const gitDate = spawnSync("git", ["log", "-1", "--format=%cI"], { encoding: "utf8" });
const gitSubject = spawnSync("git", ["log", "-1", "--format=%s"], { encoding: "utf8" });
const publishedAt = gitDate.status === 0 && gitDate.stdout.trim()
  ? gitDate.stdout.trim()
  : new Date().toISOString();
const notes =
  (typeof pkg.releaseNotes === "string" && pkg.releaseNotes.trim()) ||
  (gitSubject.status === 0 && gitSubject.stdout.trim()) ||
  `Wisper v${version}`;

const manifest = {
  version,
  publishedAt,
  notes,
  assets,
};

const { default: OSS } = await import("ali-oss");
const endpointUrl = new URL(process.env.OSS_ENDPOINT);
if (endpointUrl.hostname.startsWith(`${process.env.OSS_BUCKET}.`)) {
  endpointUrl.hostname = endpointUrl.hostname.slice(process.env.OSS_BUCKET.length + 1);
}

const client = new OSS({
  region: process.env.OSS_REGION,
  bucket: process.env.OSS_BUCKET,
  endpoint: endpointUrl.origin,
  accessKeyId: process.env.OSS_ACCESS_KEY_ID,
  accessKeySecret: process.env.OSS_ACCESS_KEY_SECRET,
  secure: endpointUrl.protocol === "https:",
  timeout: 300000,
});

async function withRetry(label, fn, attempts = 3) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      if (err?.status === 404) throw err;
      lastErr = err;
      if (i < attempts) {
        console.warn(`[retry ${i}/${attempts - 1}] ${label}: ${err?.message || err}`);
        await new Promise((r) => setTimeout(r, 3000 * i));
      }
    }
  }
  throw lastErr;
}

async function putImmutable(key, bytes, contentType, filePath = null) {
  let exists = false;
  try {
    await withRetry(`head ${key}`, () => client.head(key));
    exists = true;
  } catch (err) {
    if (err?.status !== 404) throw err;
  }
  if (exists) {
    const existing = Buffer.from((await withRetry(`get ${key}`, () => client.get(key))).content);
    if (!existing.equals(bytes)) {
      throw new Error(`Versioned object already exists with different content: ${key}`);
    }
    console.log(`Skipped identical existing object: ${key}`);
    return;
  }

  const headers = {
    ...(publicRead ? { "x-oss-object-acl": "public-read" } : {}),
    "Cache-Control": "public, max-age=31536000, immutable",
    "Content-Type": contentType,
  };

  if (filePath && bytes.length > 1024 * 1024) {
    let checkpoint;
    await withRetry(
      `multipartUpload ${key}`,
      () =>
        client.multipartUpload(key, filePath, {
          parallel: 3,
          partSize: 1024 * 1024,
          timeout: 120000,
          checkpoint,
          headers,
          progress(p, cpt) {
            checkpoint = cpt;
            if (p === 1 || Math.round(p * 100) % 25 === 0) {
              console.log(`  [${key}] ${Math.round(p * 100)}%`);
            }
          },
        }),
      6
    );
  } else {
    await withRetry(`put ${key}`, () =>
      client.put(key, bytes, {
        timeout: 180000,
        headers: {
          "x-oss-forbid-overwrite": "true",
          ...headers,
        },
      })
    );
  }
  console.log(`Uploaded immutable object: ${key} (${bytes.length} bytes)`);
}

for (const asset of assets) {
  const fullPath = join(directory, asset.filename);
  const bytes = readFileSync(fullPath);
  await putImmutable(
    `${ossPrefix}/${version}/${asset.filename}`,
    bytes,
    "application/octet-stream",
    fullPath
  );
}

const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8");
await putImmutable(
  `${ossPrefix}/${version}/manifest.json`,
  manifestBytes,
  "application/json; charset=utf-8"
);

// Publish latest.json pointer last so clients never observe a partial release
const latestKey = `${ossPrefix}/latest.json`;
await withRetry(`put ${latestKey}`, () =>
  client.put(latestKey, manifestBytes, {
    timeout: 120000,
    headers: {
      ...(publicRead ? { "x-oss-object-acl": "public-read" } : {}),
      "Cache-Control": "public, max-age=60",
      "Content-Type": "application/json; charset=utf-8",
    },
  })
);
console.log(`Updated latest release pointer: ${downloadOrigin}/${latestKey}`);
