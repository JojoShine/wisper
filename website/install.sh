#!/usr/bin/env bash
set -euo pipefail

if [ "$(uname -s)" != "Darwin" ]; then
  echo "Wisper install.sh is for macOS only."
  exit 1
fi

ARCH_RAW="$(uname -m)"
if [ "$ARCH_RAW" = "arm64" ]; then
  ARCH="aarch64"
else
  ARCH="x86_64"
fi

OSS_BASE="https://tbtparent-me.oss-cn-hangzhou.aliyuncs.com/Download/wisper/releases"
MANIFEST_URL="https://tbtparent.me/wisper/latest.json"
FALLBACK_VERSION="0.1.1"

VERSION="$(curl -fsSL "$MANIFEST_URL" 2>/dev/null | sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1 || true)"
if [ -z "$VERSION" ]; then
  VERSION="$FALLBACK_VERSION"
fi

DMG_URL="${OSS_BASE}/${VERSION}/Wisper-${VERSION}-macos-${ARCH}.dmg"
TMP_DIR="$(mktemp -d)"
MOUNT_DIR="${TMP_DIR}/mnt"
DMG_FILE="${TMP_DIR}/Wisper.dmg"

cleanup() {
  if [ -d "$MOUNT_DIR" ]; then
    hdiutil detach "$MOUNT_DIR" -quiet >/dev/null 2>&1 || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

echo "-> 正在下载 Wisper v${VERSION} (${ARCH})..."
curl -fL --progress-bar "$DMG_URL" -o "$DMG_FILE"

echo "-> 正在挂载安装包..."
mkdir -p "$MOUNT_DIR"
hdiutil attach "$DMG_FILE" -nobrowse -quiet -mountpoint "$MOUNT_DIR"

echo "-> 正在安装至 /Applications/Wisper.app..."
rm -rf "/Applications/Wisper.app"
ditto "${MOUNT_DIR}/Wisper.app" "/Applications/Wisper.app"
xattr -cr "/Applications/Wisper.app" >/dev/null 2>&1 || true

echo "-> 安装完成！正在启动 Wisper v${VERSION}..."
open -a "/Applications/Wisper.app"
