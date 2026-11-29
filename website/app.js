const OSS_BASE =
  "https://tbtparent-me.oss-cn-hangzhou.aliyuncs.com/Download/wisper/releases";
const SAME_ORIGIN_LATEST = "./latest.json";
const OSS_LATEST_URL = `${OSS_BASE}/latest.json`;

const FALLBACK_MANIFEST = {
  version: "0.1.0",
  publishedAt: "",
  notes: "Wisper v0.1.0 首个双端发行版：混合检索、就地透视、低语面板、完整 Markdown / KaTeX / Mermaid 实时渲染与 AI 学习闭环。",
  assets: [
    {
      platform: "macos",
      arch: "aarch64",
      filename: "Wisper-0.1.0-macos-aarch64.dmg",
      url: `${OSS_BASE}/0.1.0/Wisper-0.1.0-macos-aarch64.dmg`,
      size: 0,
      sha256: "",
    },
    {
      platform: "macos",
      arch: "x86_64",
      filename: "Wisper-0.1.0-macos-x86_64.dmg",
      url: `${OSS_BASE}/0.1.0/Wisper-0.1.0-macos-x86_64.dmg`,
      size: 0,
      sha256: "",
    },
    {
      platform: "windows",
      arch: "x86_64",
      filename: "Wisper-0.1.0-windows-x86_64.exe",
      url: `${OSS_BASE}/0.1.0/Wisper-0.1.0-windows-x86_64.exe`,
      size: 0,
      sha256: "",
    },
  ],
};

function detectPlatform() {
  const ua = navigator.userAgent || "";
  const plat = navigator.platform || "";
  if (/Win/i.test(ua) || /Win/i.test(plat)) {
    return { platform: "windows", arch: "x86_64" };
  }
  if (/Mac/i.test(ua) || /Mac/i.test(plat)) {
    // Most modern macOS browsers report Intel in UA even on Apple Silicon; prefer aarch64 as recommended default
    return { platform: "macos", arch: "aarch64" };
  }
  return { platform: "macos", arch: "aarch64" };
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "OSS 直链";
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function platformMeta(asset) {
  if (asset.platform === "macos" && asset.arch === "aarch64") {
    return {
      title: "macOS · Apple Silicon",
      sub: "适配 M1 / M2 / M3 / M4 芯片 · DMG 安装包",
      btn: "下载 macOS (ARM64)",
      short: "macOS (Apple Silicon)",
    };
  }
  if (asset.platform === "macos" && asset.arch === "x86_64") {
    return {
      title: "macOS · Intel",
      sub: "适配 x86_64 Intel Mac · DMG 安装包",
      btn: "下载 macOS (Intel)",
      short: "macOS (Intel)",
    };
  }
  return {
    title: "Windows · 64 位",
    sub: "适配 Windows 10 / 11 (x64) · NSIS 安装程序",
    btn: "下载 Windows (x64)",
    short: "Windows (x64)",
  };
}

function renderRelease(manifest, live) {
  const detected = detectPlatform();
  const version = manifest.version || "0.1.0";
  const assets = Array.isArray(manifest.assets) && manifest.assets.length
    ? manifest.assets
    : FALLBACK_MANIFEST.assets;

  const pillText = document.getElementById("hero-version-text");
  if (pillText) {
    pillText.textContent = `v${version} · macOS & Windows`;
  }

  const primary =
    assets.find(
      (a) => a.platform === detected.platform && a.arch === detected.arch
    ) || assets[0];

  const primaryBtn = document.getElementById("primary-download-btn");
  const primaryLabel = document.getElementById("primary-download-label");
  const heroMeta = document.getElementById("hero-download-meta");
  if (primary && primaryBtn && primaryLabel) {
    const meta = platformMeta(primary);
    primaryBtn.href = primary.url;
    primaryLabel.textContent = `下载 ${meta.short} · v${version}`;
    if (heroMeta) {
      const sizeStr = primary.size ? ` · ${formatBytes(primary.size)}` : "";
      heroMeta.textContent = `已自动匹配你的系统（${meta.short}${sizeStr}）· 阿里云 OSS 高速直链`;
    }
  }

  const summary = document.getElementById("release-summary");
  if (summary) {
    summary.textContent = live
      ? `当前最新版本 v${version}（实时联动阿里云 OSS 分发，支持应用内一键检查更新）`
      : `当前版本 v${version}（安装包构建发布中，完成后自动同步至阿里云 OSS）`;
  }

  const container = document.getElementById("download-cards");
  if (container) {
    container.innerHTML = "";
    for (const asset of assets) {
      const meta = platformMeta(asset);
      const isRec =
        asset.platform === detected.platform && asset.arch === detected.arch;
      const card = document.createElement("div");
      card.className = `dl-card${isRec ? " recommended" : ""}`;
      card.innerHTML = `
        <div class="dl-head">
          <div class="dl-title">${meta.title}</div>
          ${isRec ? '<span class="dl-badge">推荐</span>' : ""}
        </div>
        <div class="dl-sub">${meta.sub}</div>
        <a class="dl-btn" href="${asset.url}" rel="noopener">${meta.btn} ↓</a>
        <div class="dl-foot">
          <span>${asset.filename} · ${formatBytes(asset.size)}</span>
          ${
            asset.sha256
              ? `<button class="sha-btn" type="button" data-sha="${asset.sha256}" title="点击复制 SHA-256 校验值">SHA256</button>`
              : ""
          }
        </div>
      `;
      container.appendChild(card);
    }

    container.querySelectorAll(".sha-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const sha = btn.getAttribute("data-sha") || "";
        if (!sha) return;
        try {
          await navigator.clipboard.writeText(sha);
          const old = btn.textContent;
          btn.textContent = "已复制 ✓";
          setTimeout(() => (btn.textContent = old), 1600);
        } catch {
          // ignore
        }
      });
    });
  }

  if (manifest.notes) {
    const rnBox = document.getElementById("release-notes-box");
    const rnVer = document.getElementById("rn-version");
    const rnDate = document.getElementById("rn-date");
    const rnBody = document.getElementById("rn-body");
    if (rnBox && rnVer && rnDate && rnBody) {
      rnBox.classList.remove("hidden");
      rnVer.textContent = `v${version} 版本说明`;
      rnDate.textContent = formatDate(manifest.publishedAt);
      rnBody.textContent = manifest.notes;
    }
  }
}

async function hydrateLatestRelease() {
  renderRelease(FALLBACK_MANIFEST, false);
  const ts = Math.floor(Date.now() / 60000);
  for (const url of [`${SAME_ORIGIN_LATEST}?t=${ts}`, `${OSS_LATEST_URL}?t=${ts}`]) {
    try {
      const resp = await fetch(url, { cache: "no-store" });
      if (!resp.ok) continue;
      const data = await resp.json();
      if (data && data.version && Array.isArray(data.assets)) {
        renderRelease(data, true);
        return;
      }
    } catch {
      // try next endpoint
    }
  }
}

function setupInteractions() {
  // Theme switcher (defaults to monochrome dark, respects saved choice)
  const html = document.documentElement;
  const themeBtn = document.getElementById("theme-toggle");
  const themeIcon = document.getElementById("theme-icon");
  const saved = localStorage.getItem("wisper_site_theme");
  if (saved === "light" || saved === "dark") {
    html.setAttribute("data-theme", saved);
  }
  const syncThemeIcon = () => {
    if (!themeIcon) return;
    themeIcon.textContent =
      html.getAttribute("data-theme") === "dark" ? "☀︎" : "☾";
  };
  syncThemeIcon();
  themeBtn?.addEventListener("click", () => {
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    html.setAttribute("data-theme", next);
    localStorage.setItem("wisper_site_theme", next);
    syncThemeIcon();
  });

  // Interactive Hero Preview Tabs & Inline Peek toggle
  const searchOverlay = document.getElementById("mock-search-overlay");
  const peekCard = document.getElementById("mock-peek-card");
  const peekTrigger = document.getElementById("mock-peek-trigger");

  document.querySelectorAll(".ptab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".ptab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const scene = btn.getAttribute("data-scene");
      if (scene === "search") {
        searchOverlay?.classList.remove("hidden");
      } else {
        searchOverlay?.classList.add("hidden");
      }
    });
  });

  peekTrigger?.addEventListener("click", () => {
    peekCard?.classList.toggle("hidden");
  });

  // Copy one-line install & Gatekeeper commands
  const bindCopy = (btnId, codeId) => {
    const btn = document.getElementById(btnId);
    const code = document.getElementById(codeId);
    btn?.addEventListener("click", async () => {
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code.textContent || "");
        btn.textContent = "已复制 ✓";
        setTimeout(() => (btn.textContent = "复制"), 1600);
      } catch {
        // ignore
      }
    });
  };
  bindCopy("install-copy", "install-code");
  bindCopy("gk-copy", "gk-code");
}

setupInteractions();
hydrateLatestRelease();
