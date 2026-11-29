import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

if (process.platform !== "darwin") {
  throw new Error("scripts/package-macos.mjs must run on macOS");
}

const arch = process.argv[2] || (process.arch === "arm64" ? "aarch64" : "x86_64");
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const version = pkg.version;
const appPath = path.resolve("src-tauri/target/release/bundle/macos/Wisper.app");
const outDir = path.resolve("release-packages");
mkdirSync(outDir, { recursive: true });

const tmpDir = path.join(process.env.RUNNER_TEMP || os.tmpdir(), `wisper-sign-${Date.now()}`);
mkdirSync(tmpDir, { recursive: true, mode: 0o700 });

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, { encoding: "utf8", ...options });
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} failed:\n${res.stderr || res.stdout || res.error || ""}`);
  }
  return res.stdout;
}

try {
  const p12Path = path.join(tmpDir, "identity.p12");
  const passPath = path.join(tmpDir, "password.txt");

  if (process.env.MACOS_SIGNING_P12_BASE64 && process.env.MACOS_SIGNING_PASSWORD) {
    writeFileSync(p12Path, Buffer.from(process.env.MACOS_SIGNING_P12_BASE64, "base64"), { mode: 0o600 });
    writeFileSync(passPath, process.env.MACOS_SIGNING_PASSWORD, { mode: 0o600 });
    console.log("Using configured MACOS_SIGNING_P12_BASE64 signing identity");
  } else {
    // Generate a valid X.509 Code Signing certificate so macOS Gatekeeper verifies
    // signature integrity (shows "Open Anyway" in Privacy & Security instead of "damaged").
    const pass = "wisper-ci-sign";
    const keyPath = path.join(tmpDir, "key.pem");
    const certPath = path.join(tmpDir, "cert.pem");
    const extPath = path.join(tmpDir, "ext.cnf");
    writeFileSync(
      extPath,
      [
        "[req]",
        "distinguished_name = dn",
        "x509_extensions = codesign",
        "prompt = no",
        "[dn]",
        "CN = Wisper Release",
        "O = Wisper",
        "[codesign]",
        "basicConstraints = critical, CA:FALSE",
        "keyUsage = critical, digitalSignature",
        "extendedKeyUsage = critical, codeSigning",
      ].join("\n") + "\n"
    );

    run("openssl", [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      keyPath,
      "-out",
      certPath,
      "-days",
      "3650",
      "-config",
      extPath,
    ]);

    // macOS SecPKCS12Import requires standard PKCS12 PBE compatibility (works on both LibreSSL & OpenSSL 3)
    const pkcsArgs = [
      "pkcs12",
      "-export",
      "-out",
      p12Path,
      "-inkey",
      keyPath,
      "-in",
      certPath,
      "-passout",
      `pass:${pass}`,
    ];
    const openSslVer = run("openssl", ["version"]);
    if (/OpenSSL 3\./i.test(openSslVer)) {
      pkcsArgs.push("-legacy");
    }
    run("openssl", pkcsArgs);
    writeFileSync(passPath, pass, { mode: 0o600 });
    console.log("Generated X.509 Code Signing certificate for macOS bundle integrity");
  }

  // Compile in-memory Apple Security.framework signer
  const signerBin = path.join(tmpDir, "wisper-signer");
  run("clang", [
    "-O2",
    "-fobjc-arc",
    "-Wno-incompatible-pointer-types",
    path.resolve("scripts/macos-sign.m"),
    "-framework",
    "Foundation",
    "-framework",
    "Security",
    "-o",
    signerBin,
  ]);

  // Strip extended attributes before signing so seal is completely clean
  run("/usr/bin/xattr", ["-cr", appPath]);
  run(signerBin, [p12Path, passPath, appPath, "app.wisper.desktop"]);
  run("/usr/bin/codesign", ["--verify", "--deep", "--strict", "--verbose=2", appPath]);

  // Package clean DMG with Applications symlink
  const dmgRoot = path.join(tmpDir, "dmg-root");
  mkdirSync(dmgRoot, { recursive: true });
  run("/usr/bin/ditto", [appPath, path.join(dmgRoot, "Wisper.app")]);
  run("/bin/ln", ["-s", "/Applications", path.join(dmgRoot, "Applications")]);

  const dmgOut = path.join(outDir, `Wisper-${version}-macos-${arch}.dmg`);
  run("/usr/bin/hdiutil", [
    "create",
    "-volname",
    "Wisper",
    "-srcfolder",
    dmgRoot,
    "-ov",
    "-format",
    "UDZO",
    dmgOut,
  ]);
  console.log(`Signed Wisper.app and packaged ${dmgOut}`);
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
