import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Info,
  Keyboard,
  Loader2,
  RefreshCw,
  Sliders,
  Sparkles,
  X,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  AppSettings,
  UpdateCheckResult,
  UpdateProgress,
  VaultStats,
} from "../types";
import {
  checkForUpdates,
  getVaultStats,
  installUpdateAndRestart,
  isMacPlatform,
  listenUpdateProgress,
  pickVaultDirectory,
  rebuildEmbeddings,
  testLlmConnection,
} from "../api";
import { AppleSelect, type SelectOption } from "./AppleSelect";
import { WisperLogo } from "./WisperLogo";

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onSave: (next: AppSettings) => Promise<void>;
}

type SettingsTab = "general" | "vault" | "ai" | "shortcuts" | "about";

const ACCENT_PRESETS = [
  { name: "极简黑白（默认）", hex: "mono" },
  { name: "Apple 蓝", hex: "#007AFF" },
  { name: "靛蓝", hex: "#5856D6" },
  { name: "青蓝", hex: "#32ADE6" },
  { name: "森林绿", hex: "#248A3D" },
];

const LLM_PROVIDER_OPTIONS: SelectOption[] = [
  { value: "gemini", label: "Gemini", description: "Google Gemini API" },
  { value: "openai", label: "OpenAI", description: "GPT-4o / o3 系列" },
  { value: "deepseek", label: "DeepSeek", description: "DeepSeek Chat / R1" },
  { value: "ollama", label: "本地 Ollama", description: "离线私有模型" },
];

const DEBOUNCE_OPTIONS: SelectOption[] = [
  { value: "400", label: "400 ms", description: "更灵敏" },
  { value: "800", label: "800 ms", description: "均衡推荐" },
  { value: "1200", label: "1200 ms", description: "更静默省电" },
];

export function SettingsModal({
  open,
  settings,
  onClose,
  onSave,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>("ai");
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [stats, setStats] = useState<VaultStats | null>(null);
  const [rebuilding, setRebuilding] = useState(false);
  const [rebuildMsg, setRebuildMsg] = useState<string | null>(null);
  const [testingLlm, setTestingLlm] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  // Check & install updates state
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateErr, setUpdateErr] = useState<string | null>(null);

  const isMac = isMacPlatform();

  useEffect(() => {
    if (!open) return;
    let unlisten: (() => void) | null = null;
    listenUpdateProgress((p) => setUpdateProgress(p)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setDraft(settings);
    setRebuildMsg(null);
    setTestMsg(null);
    getVaultStats()
      .then(setStats)
      .catch(() => {});
  }, [open, settings]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const updateAndSave = async (patch: Partial<AppSettings>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    await onSave(next);
  };

  const handlePickVault = async () => {
    const picked = await pickVaultDirectory(draft.vaultPath);
    if (picked) {
      await updateAndSave({ vaultPath: picked });
      const nextStats = await getVaultStats().catch(() => null);
      if (nextStats) setStats(nextStats);
    }
  };

  const handleRebuild = async () => {
    setRebuilding(true);
    setRebuildMsg(null);
    try {
      await onSave(draft);
      const nextStats = await rebuildEmbeddings();
      setStats(nextStats);
      setRebuildMsg(
        `已完成索引：${nextStats.noteCount} 篇笔记，${nextStats.embeddedChunkCount}/${nextStats.chunkCount} 段落向量化`
      );
    } catch (err) {
      setRebuildMsg(String(err));
    } finally {
      setRebuilding(false);
    }
  };

  const handleTestLlm = async () => {
    setTestingLlm(true);
    setTestMsg(null);
    try {
      await onSave(draft);
      const msg = await testLlmConnection(draft);
      setTestMsg({ ok: true, text: msg });
    } catch (err) {
      setTestMsg({ ok: false, text: String(err) });
    } finally {
      setTestingLlm(false);
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateErr(null);
    setUpdateProgress(null);
    try {
      await onSave(draft);
      const res = await checkForUpdates(draft.updateFeedUrl);
      setUpdateInfo(res);
    } catch (err) {
      setUpdateErr(String(err));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo?.downloadUrl || installingUpdate) return;
    setInstallingUpdate(true);
    setUpdateErr(null);
    setUpdateProgress({
      stage: "downloading",
      percent: 2,
      message: "准备下载更新包…",
    });
    try {
      await installUpdateAndRestart(
        updateInfo.downloadUrl,
        updateInfo.downloadSha256
      );
    } catch (err) {
      setUpdateErr(String(err));
      setInstallingUpdate(false);
      setUpdateProgress(null);
    }
  };

  const navItems: Array<{
    id: SettingsTab;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      id: "general",
      label: "通用与外观",
      icon: <Sliders size={14} strokeWidth={1.5} />,
    },
    {
      id: "vault",
      label: "知识库与同步",
      icon: <FolderOpen size={14} strokeWidth={1.5} />,
    },
    {
      id: "ai",
      label: "AI 与向量模型",
      icon: <Sparkles size={14} strokeWidth={1.5} />,
    },
    {
      id: "shortcuts",
      label: "快捷键",
      icon: <Keyboard size={14} strokeWidth={1.5} />,
    },
    {
      id: "about",
      label: "关于与更新",
      icon: <Info size={14} strokeWidth={1.5} />,
    },
  ];

  const mod = isMac ? "⌘" : "Ctrl + ";
  const opt = isMac ? "⌥" : "Alt + ";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center select-none"
      style={{
        background: "var(--w-backdrop)",
        backdropFilter: "blur(3px)",
        WebkitBackdropFilter: "blur(3px)",
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-popover w-[690px] max-w-[94vw] h-[510px] max-h-[88vh] rounded-[12px] overflow-hidden flex">
        {/* Left Navigation */}
        <aside className="w-sidebar w-[192px] shrink-0 flex flex-col p-2.5">
          <div className="h-8 px-2 flex items-center justify-between mb-2">
            <span
              className="text-[12px] font-medium"
              style={{ color: "var(--w-text-3)" }}
            >
              偏好设置
            </span>
            <button
              onClick={onClose}
              className="w-5 h-5 rounded flex items-center justify-center hover:bg-[var(--w-hover)]"
              style={{ color: "var(--w-text-3)" }}
            >
              <X size={13} strokeWidth={1.6} />
            </button>
          </div>
          <nav className="space-y-0.5 text-[12.5px]">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className="w-full w-tree-item px-2.5 flex items-center gap-2 cursor-pointer"
                  style={
                    active
                      ? {
                          color: "var(--w-accent)",
                          background: "var(--w-accent-soft)",
                          fontWeight: 500,
                        }
                      : undefined
                  }
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
          <div
            className="mt-auto px-2.5 py-2 flex items-center gap-2 text-[11px]"
            style={{ color: "var(--w-text-4)" }}
          >
            <WisperLogo size={18} />
            <span>Wisper v0.1.4</span>
          </div>
        </aside>

        {/* Right Content */}
        <div
          className="flex-1 overflow-y-auto p-6 space-y-5 text-[12.5px]"
          style={{ background: "var(--w-right)" }}
        >
          {/* TAB: GENERAL */}
          {tab === "general" && (
            <>
              <h2
                className="text-[15px] font-semibold"
                style={{ color: "var(--w-text)" }}
              >
                通用与外观
              </h2>
              <div className="space-y-1.5">
                <div
                  className="text-[11px] px-1"
                  style={{ color: "var(--w-text-3)" }}
                >
                  主题与强调色
                </div>
                <div
                  className="rounded-[9px] w-hairline divide-y divide-[var(--w-border)]"
                  style={{ background: "var(--w-card)" }}
                >
                  <div className="px-3.5 py-2.5 flex items-center justify-between">
                    <span style={{ color: "var(--w-text)" }}>外观模式</span>
                    <div className="w-seg-track inline-flex p-[2px] rounded-[7px] text-[11.5px]">
                      {(
                        [
                          { id: "system", label: "跟随系统" },
                          { id: "light", label: "浅色" },
                          { id: "dark", label: "深色" },
                        ] as const
                      ).map((optTheme) => (
                        <button
                          key={optTheme.id}
                          onClick={() => updateAndSave({ theme: optTheme.id })}
                          className={`w-seg-btn px-2.5 py-[2.5px] rounded-[5px] ${
                            draft.theme === optTheme.id ? "active" : ""
                          }`}
                        >
                          {optTheme.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="px-3.5 py-2.5 flex items-center justify-between">
                    <span style={{ color: "var(--w-text)" }}>系统强调色</span>
                    <div className="flex items-center gap-2">
                      {ACCENT_PRESETS.map((c) => {
                        const normalized = (draft.accentColor || "mono").toLowerCase();
                        const selected = normalized === c.hex.toLowerCase();
                        const isMono = c.hex === "mono";
                        return (
                          <button
                            key={c.hex}
                            title={c.name}
                            onClick={() =>
                              updateAndSave({ accentColor: c.hex })
                            }
                            className="w-4 h-4 rounded-full transition-transform cursor-pointer"
                            style={{
                              background: isMono
                                ? "linear-gradient(135deg, #1D1D1F 50%, #F2F2F7 50%)"
                                : c.hex,
                              border: isMono
                                ? "0.5px solid var(--w-border-strong)"
                                : "none",
                              boxShadow: selected
                                ? `0 0 0 2px var(--w-card), 0 0 0 3.5px ${
                                    isMono ? "var(--w-text)" : c.hex
                                  }`
                                : "none",
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Software Update row inside General too */}
              <div className="space-y-1.5">
                <div
                  className="text-[11px] px-1"
                  style={{ color: "var(--w-text-3)" }}
                >
                  软件更新
                </div>
                <div
                  className="rounded-[9px] w-hairline px-3.5 py-2.5 flex items-center justify-between"
                  style={{ background: "var(--w-card)" }}
                >
                  <div>
                    <div style={{ color: "var(--w-text)" }}>
                      当前版本 v{updateInfo?.currentVersion ?? "0.1.4"}
                    </div>
                    <div
                      className="text-[11px] mt-0.5"
                      style={{ color: "var(--w-text-3)" }}
                    >
                      {updateInfo
                        ? updateInfo.statusMessage
                        : "点击检查是否有新版本可用"}
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setTab("about");
                      handleCheckUpdate();
                    }}
                    className="px-2.5 py-1 rounded-[6px] text-[11.5px] w-hairline hover:bg-[var(--w-hover)] cursor-pointer"
                    style={{ color: "var(--w-text)" }}
                  >
                    检查更新
                  </button>
                </div>
              </div>
            </>
          )}

          {/* TAB: VAULT */}
          {tab === "vault" && (
            <>
              <h2
                className="text-[15px] font-semibold"
                style={{ color: "var(--w-text)" }}
              >
                知识库与同步
              </h2>
              <div className="space-y-1.5">
                <div
                  className="text-[11px] px-1"
                  style={{ color: "var(--w-text-3)" }}
                >
                  Local-First 纯本地 Markdown 目录
                </div>
                <div
                  className="rounded-[9px] w-hairline divide-y divide-[var(--w-border)]"
                  style={{ background: "var(--w-card)" }}
                >
                  <div className="px-3.5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div style={{ color: "var(--w-text)" }}>当前知识库路径</div>
                      <div
                        className="text-[11.5px] font-mono truncate mt-0.5 select-text"
                        style={{ color: "var(--w-text-3)" }}
                      >
                        {draft.vaultPath}
                      </div>
                    </div>
                    <button
                      onClick={handlePickVault}
                      className="shrink-0 px-2.5 py-1 rounded-[6px] text-[12px] w-hairline hover:bg-[var(--w-hover)] cursor-pointer"
                      style={{ color: "var(--w-text)" }}
                    >
                      更改目录…
                    </button>
                  </div>

                  <div className="px-3.5 py-2.5 flex items-center justify-between">
                    <span style={{ color: "var(--w-text)" }}>本地索引统计</span>
                    <span
                      className="text-[12px]"
                      style={{ color: "var(--w-text-3)" }}
                    >
                      {stats
                        ? `${stats.noteCount} 篇笔记 · ${stats.chunkCount} 个段落块（${stats.embeddedChunkCount} 已向量化）`
                        : "加载中…"}
                    </span>
                  </div>
                </div>
                <p
                  className="text-[11.5px] leading-relaxed px-1 pt-1"
                  style={{ color: "var(--w-text-3)" }}
                >
                  所有笔记均以标准 Markdown + YAML Frontmatter 存储，SQLite 索引库独立存放在本机应用数据目录中，天然兼容 iCloud Drive、OneDrive、Git 或 Syncthing 多端同步。
                </p>
              </div>
            </>
          )}

          {/* TAB: AI & EMBEDDING */}
          {tab === "ai" && (
            <>
              <h2
                className="text-[15px] font-semibold"
                style={{ color: "var(--w-text)" }}
              >
                AI 与向量模型
              </h2>

              {/* Embedding Group */}
              <div className="space-y-1.5">
                <div
                  className="text-[11px] px-1"
                  style={{ color: "var(--w-text-3)" }}
                >
                  语义检索与低语向量模型（Embedding）
                </div>
                <div
                  className="rounded-[9px] w-hairline divide-y divide-[var(--w-border)]"
                  style={{ background: "var(--w-card)" }}
                >
                  <div className="px-3.5 py-2.5 flex items-center justify-between">
                    <span style={{ color: "var(--w-text)" }}>运行模式</span>
                    <div className="w-seg-track inline-flex p-[2px] rounded-[7px] text-[11.5px]">
                      {(
                        [
                          { id: "ollama", label: "本地 Ollama" },
                          { id: "cloud", label: "云端 API" },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          onClick={() => updateAndSave({ embeddingMode: m.id })}
                          className={`w-seg-btn px-2.5 py-[2.5px] rounded-[5px] ${
                            draft.embeddingMode === m.id ? "active" : ""
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                    <span style={{ color: "var(--w-text)" }}>模型名称</span>
                    <input
                      value={draft.embeddingModel}
                      onChange={(e) =>
                        setDraft({ ...draft, embeddingModel: e.target.value })
                      }
                      onBlur={() => onSave(draft)}
                      className="w-[210px] text-right font-mono text-[11.5px] px-2.5 py-1 rounded-[6px] outline-none select-text w-hairline"
                      style={{
                        background: "var(--w-surface)",
                        color: "var(--w-text)",
                      }}
                    />
                  </div>

                  <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                    <span style={{ color: "var(--w-text)" }}>服务地址</span>
                    <input
                      value={
                        draft.embeddingMode === "ollama"
                          ? draft.ollamaUrl
                          : draft.cloudEmbeddingUrl
                      }
                      onChange={(e) =>
                        setDraft(
                          draft.embeddingMode === "ollama"
                            ? { ...draft, ollamaUrl: e.target.value }
                            : { ...draft, cloudEmbeddingUrl: e.target.value }
                        )
                      }
                      onBlur={() => onSave(draft)}
                      className="w-[210px] text-right font-mono text-[11.5px] px-2.5 py-1 rounded-[6px] outline-none select-text w-hairline"
                      style={{
                        background: "var(--w-surface)",
                        color: "var(--w-text)",
                      }}
                    />
                  </div>

                  {draft.embeddingMode === "cloud" && (
                    <div className="px-3.5 py-2 flex items-center justify-between gap-3">
                      <span style={{ color: "var(--w-text)" }}>API Key</span>
                      <input
                        type="password"
                        value={draft.cloudEmbeddingKey}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            cloudEmbeddingKey: e.target.value,
                          })
                        }
                        onBlur={() => onSave(draft)}
                        placeholder="sk-..."
                        className="w-[210px] text-right font-mono text-[11.5px] px-2.5 py-1 rounded-[6px] outline-none select-text w-hairline"
                        style={{
                          background: "var(--w-surface)",
                          color: "var(--w-text)",
                        }}
                      />
                    </div>
                  )}

                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <span
                      className="text-[11.5px]"
                      style={{ color: "var(--w-text-3)" }}
                    >
                      {stats
                        ? `${stats.embeddedChunkCount} / ${stats.chunkCount} 段落已向量化`
                        : "本地余弦兜底已开启"}
                    </span>
                    <button
                      onClick={handleRebuild}
                      disabled={rebuilding}
                      className="px-2.5 py-1 rounded-[6px] text-[11.5px] w-hairline inline-flex items-center gap-1 hover:bg-[var(--w-hover)] disabled:opacity-50 cursor-pointer"
                      style={{ color: "var(--w-text)" }}
                    >
                      {rebuilding && (
                        <Loader2 size={11} className="animate-spin" />
                      )}
                      <span>重建向量索引</span>
                    </button>
                  </div>
                </div>
                {rebuildMsg && (
                  <div
                    className="text-[11.5px] px-1"
                    style={{ color: "var(--w-text-3)" }}
                  >
                    {rebuildMsg}
                  </div>
                )}
              </div>

              {/* LLM Group */}
              <div className="space-y-1.5">
                <div
                  className="text-[11px] px-1"
                  style={{ color: "var(--w-text-3)" }}
                >
                  AI 学习助手（提炼要点 / 费曼检验 / 场景出题）
                </div>
                <div
                  className="rounded-[9px] w-hairline divide-y divide-[var(--w-border)]"
                  style={{ background: "var(--w-card)" }}
                >
                  <div className="px-3.5 py-2 flex items-center justify-between">
                    <span style={{ color: "var(--w-text)" }}>服务商</span>
                    <AppleSelect
                      value={draft.llmProvider}
                      options={LLM_PROVIDER_OPTIONS}
                      minWidth={154}
                      onChange={(provider) => {
                        const defaultModel =
                          provider === "gemini"
                            ? "gemini-2.5-flash"
                            : provider === "deepseek"
                            ? "deepseek-chat"
                            : provider === "ollama"
                            ? "qwen2.5:7b"
                            : "gpt-4o-mini";
                        updateAndSave({
                          llmProvider: provider,
                          llmModel: defaultModel,
                        });
                      }}
                    />
                  </div>

                  <div className="px-3.5 py-2 flex items-center justify-between">
                    <span style={{ color: "var(--w-text)" }}>模型名称</span>
                    <input
                      value={draft.llmModel}
                      onChange={(e) =>
                        setDraft({ ...draft, llmModel: e.target.value })
                      }
                      onBlur={() => onSave(draft)}
                      className="w-[210px] text-right font-mono text-[11.5px] px-2.5 py-1 rounded-[6px] outline-none select-text w-hairline"
                      style={{
                        background: "var(--w-surface)",
                        color: "var(--w-text)",
                      }}
                    />
                  </div>

                  {draft.llmProvider !== "ollama" && (
                    <div className="px-3.5 py-2 flex items-center justify-between">
                      <span style={{ color: "var(--w-text)" }}>API Key</span>
                      <input
                        type="password"
                        value={draft.llmApiKey}
                        onChange={(e) =>
                          setDraft({ ...draft, llmApiKey: e.target.value })
                        }
                        onBlur={() => onSave(draft)}
                        placeholder="粘贴 API Key…"
                        className="w-[210px] text-right font-mono text-[11.5px] px-2.5 py-1 rounded-[6px] outline-none select-text w-hairline"
                        style={{
                          background: "var(--w-surface)",
                          color: "var(--w-text)",
                        }}
                      />
                    </div>
                  )}

                  <div className="px-3.5 py-2.5 flex items-center justify-between">
                    <span className="text-[11.5px]">
                      {testMsg ? (
                        <span
                          style={{
                            color: testMsg.ok
                              ? "var(--w-green)"
                              : "var(--w-amber)",
                          }}
                        >
                          {testMsg.text}
                        </span>
                      ) : (
                        <span style={{ color: "var(--w-text-3)" }}>
                          配置后支持 ⌘J 轻量学习指令
                        </span>
                      )}
                    </span>
                    <button
                      onClick={handleTestLlm}
                      disabled={testingLlm}
                      className="px-2.5 py-1 rounded-[6px] text-[11.5px] w-hairline inline-flex items-center gap-1 hover:bg-[var(--w-hover)] disabled:opacity-50 cursor-pointer"
                      style={{ color: "var(--w-text)" }}
                    >
                      {testingLlm && (
                        <Loader2 size={11} className="animate-spin" />
                      )}
                      <span>测试连接</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Whisper Toggle & Debounce */}
              <div className="space-y-1.5">
                <div
                  className="text-[11px] px-1"
                  style={{ color: "var(--w-text-3)" }}
                >
                  低语面板（Whisper）
                </div>
                <div
                  className="rounded-[9px] w-hairline divide-y divide-[var(--w-border)]"
                  style={{ background: "var(--w-card)" }}
                >
                  <div className="px-3.5 py-2.5 flex items-center justify-between">
                    <span style={{ color: "var(--w-text)" }}>写作时静默联想</span>
                    <button
                      onClick={() =>
                        updateAndSave({ whisperEnabled: !draft.whisperEnabled })
                      }
                      className="w-9 h-5 rounded-full p-0.5 flex items-center transition-colors cursor-pointer"
                      style={{
                        background: draft.whisperEnabled
                          ? "var(--w-accent)"
                          : "var(--w-border-strong)",
                        justifyContent: draft.whisperEnabled
                          ? "flex-end"
                          : "flex-start",
                      }}
                    >
                      <span
                        className="w-4 h-4 rounded-full shadow-xs"
                        style={{
                          background: draft.whisperEnabled
                            ? "var(--w-accent-fg)"
                            : "#FFFFFF",
                        }}
                      />
                    </button>
                  </div>

                  <div className="px-3.5 py-2 flex items-center justify-between">
                    <span style={{ color: "var(--w-text)" }}>联想防抖延迟</span>
                    <AppleSelect
                      value={String(draft.whisperDebounceMs || 800)}
                      options={DEBOUNCE_OPTIONS}
                      minWidth={128}
                      onChange={(val) =>
                        updateAndSave({ whisperDebounceMs: Number(val) })
                      }
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          {/* TAB: SHORTCUTS */}
          {tab === "shortcuts" && (
            <>
              <h2
                className="text-[15px] font-semibold"
                style={{ color: "var(--w-text)" }}
              >
                键盘优先快捷键
              </h2>
              <div
                className="rounded-[9px] w-hairline divide-y divide-[var(--w-border)]"
                style={{ background: "var(--w-card)" }}
              >
                {[
                  ["全局混合检索 / 以搜代建", `${mod}K`],
                  ["对光标所在 [[双链]] 就地透视", `${opt}Space`],
                  ["切换当前节点掌握状态（○ / ◐ / ●）", `${mod}⇧S`],
                  ["折叠 / 展开左侧目录树", `${mod}[`],
                  ["折叠 / 展开右侧低语面板", `${mod}]`],
                  ["呼出当前笔记 AI 学习指令", `${mod}J`],
                  ["打开偏好设置", `${mod},`],
                ].map(([label, keys]) => (
                  <div
                    key={label}
                    className="px-3.5 py-2.5 flex items-center justify-between"
                  >
                    <span style={{ color: "var(--w-text-2)" }}>{label}</span>
                    <span className="w-kbd">{keys}</span>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* TAB: ABOUT & CHECK FOR UPDATES */}
          {tab === "about" && (
            <>
              <h2
                className="text-[15px] font-semibold"
                style={{ color: "var(--w-text)" }}
              >
                关于与更新
              </h2>

              <div
                className="rounded-[10px] w-hairline p-5 flex items-center justify-between gap-4"
                style={{ background: "var(--w-card)" }}
              >
                <div className="flex items-center gap-4">
                  <WisperLogo size={54} />
                  <div>
                    <div
                      className="text-[15px] font-semibold tracking-tight"
                      style={{ color: "var(--w-text)" }}
                    >
                      Wisper
                    </div>
                    <div
                      className="text-[12px] mt-0.5"
                      style={{ color: "var(--w-text-3)" }}
                    >
                      版本 v{updateInfo?.currentVersion ?? "0.1.4"} ·{" "}
                      {updateInfo?.platform ?? "macOS"}
                    </div>
                    <div
                      className="text-[11.5px] mt-0.5"
                      style={{ color: "var(--w-text-4)" }}
                    >
                      检索驱动型个人深度学习知识库
                    </div>
                  </div>
                </div>

                <button
                  onClick={handleCheckUpdate}
                  disabled={checkingUpdate}
                  className="shrink-0 px-3.5 py-1.5 rounded-[7px] text-[12px] font-medium inline-flex items-center gap-1.5 transition-opacity disabled:opacity-50 cursor-pointer"
                  style={{
                    background: "var(--w-accent)",
                    color: "var(--w-accent-fg)",
                  }}
                >
                  {checkingUpdate ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <RefreshCw size={13} strokeWidth={1.7} />
                  )}
                  <span>{checkingUpdate ? "检查中…" : "检查更新"}</span>
                </button>
              </div>

              {updateErr && (
                <div
                  className="rounded-[9px] w-hairline px-4 py-3 text-[12px]"
                  style={{
                    background: "var(--w-card)",
                    color: "var(--w-amber)",
                  }}
                >
                  {updateErr}
                </div>
              )}

              {updateInfo && (
                <div
                  className="rounded-[9px] w-hairline p-4 space-y-2.5"
                  style={{ background: "var(--w-card)" }}
                >
                  <div className="flex items-center justify-between">
                    <div
                      className="flex items-center gap-1.5 font-medium text-[12.5px]"
                      style={{
                        color: updateInfo.hasUpdate
                          ? "var(--w-accent)"
                          : "var(--w-green)",
                      }}
                    >
                      <CheckCircle2 size={14} strokeWidth={1.7} />
                      <span>{updateInfo.statusMessage}</span>
                    </div>
                    <span
                      className="text-[11px]"
                      style={{ color: "var(--w-text-4)" }}
                    >
                      检查于 {updateInfo.checkedAt}
                    </span>
                  </div>

                  {updateInfo.releaseNotes && (
                    <p
                      className="text-[12px] leading-[1.65]"
                      style={{ color: "var(--w-text-3)" }}
                    >
                      {updateInfo.releaseNotes}
                    </p>
                  )}

                  {updateInfo.hasUpdate && updateInfo.downloadUrl && (
                    <div className="pt-1 space-y-2.5">
                      {updateProgress && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span style={{ color: "var(--w-text-2)" }}>
                              {updateProgress.message}
                            </span>
                            <span
                              className="font-mono"
                              style={{ color: "var(--w-text-3)" }}
                            >
                              {updateProgress.percent}%
                            </span>
                          </div>
                          <div
                            className="h-[3px] w-full rounded-full overflow-hidden"
                            style={{ background: "var(--w-hover)" }}
                          >
                            <div
                              className="h-full rounded-full transition-all duration-200"
                              style={{
                                width: `${updateProgress.percent}%`,
                                background: "var(--w-accent)",
                              }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="flex items-center gap-3">
                        <button
                          onClick={handleInstallUpdate}
                          disabled={installingUpdate}
                          className="px-3 py-1.5 rounded-[7px] text-[12px] font-medium inline-flex items-center gap-1.5 transition-opacity disabled:opacity-50 cursor-pointer"
                          style={{
                            background: "var(--w-accent)",
                            color: "var(--w-accent-fg)",
                          }}
                        >
                          {installingUpdate ? (
                            <Loader2 size={12.5} className="animate-spin" />
                          ) : (
                            <Download size={12.5} strokeWidth={1.8} />
                          )}
                          <span>
                            {installingUpdate
                              ? "正在覆盖安装…"
                              : `立即更新并重启${
                                  updateInfo.downloadSize > 0
                                    ? `（${(
                                        updateInfo.downloadSize /
                                        (1024 * 1024)
                                      ).toFixed(1)} MB）`
                                    : ""
                                }`}
                          </span>
                        </button>

                        <button
                          onClick={() =>
                            openUrl(updateInfo.downloadUrl).catch(() =>
                              window.open(updateInfo.downloadUrl, "_blank")
                            )
                          }
                          className="inline-flex items-center gap-1 text-[11.5px] hover:underline cursor-pointer"
                          style={{ color: "var(--w-text-3)" }}
                        >
                          <span>手动下载</span>
                          <ExternalLink size={11} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <div
                  className="text-[11px] px-1"
                  style={{ color: "var(--w-text-3)" }}
                >
                  OSS 版本更新源（latest.json 地址，发布包会自动内置）
                </div>
                <div
                  className="rounded-[9px] w-hairline px-3.5 py-2.5 flex items-center justify-between gap-3"
                  style={{ background: "var(--w-card)" }}
                >
                  <input
                    value={draft.updateFeedUrl ?? ""}
                    onChange={(e) =>
                      setDraft({ ...draft, updateFeedUrl: e.target.value })
                    }
                    onBlur={() => onSave(draft)}
                    placeholder="https://<bucket>.<endpoint>/wisper/releases/latest.json"
                    className="w-full font-mono text-[11.5px] bg-transparent outline-none select-text"
                    style={{ color: "var(--w-text)" }}
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
