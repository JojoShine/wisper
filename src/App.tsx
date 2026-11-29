import { useCallback, useEffect, useRef, useState } from "react";
import {
  aiActiveRecall,
  aiDistill,
  aiFeynmanCheck,
  appendQuickNote,
  createFolder,
  createNote,
  cycleMastery,
  deleteFolder,
  deleteNote,
  findNoteByTitle,
  getSettings,
  listFolders,
  listenVaultChanged,
  moveNote,
  readNote,
  renameFolder,
  renameNote,
  saveNote,
  saveSettings,
  saveExportDialog,
  syncAndListNotes,
  updateMastery,
  whisperSuggest,
  writeExportFile,
} from "./api";
import type {
  AiDistillResult,
  AiFeynmanResult,
  AiRecallResult,
  AiSubMode,
  AppSettings,
  MasteryStatus,
  NoteDocument,
  NoteSummary,
  RightPanelTab,
  WhisperItem,
} from "./types";
import { SidebarLeft } from "./components/SidebarLeft";
import {
  EditorPane,
  type EditorPaneHandle,
  type PeekState,
} from "./components/EditorPane";
import { SidebarRight } from "./components/SidebarRight";
import { SearchModal } from "./components/SearchModal";
import { SettingsModal } from "./components/SettingsModal";
import { ShareCardModal } from "./components/ShareCardModal";
import {
  InteractiveGuide,
  type GuideProgress,
} from "./components/InteractiveGuide";

const DEFAULT_SETTINGS: AppSettings = {
  vaultPath: "",
  theme: "system",
  accentColor: "mono",
  embeddingMode: "ollama",
  ollamaUrl: "http://localhost:11434",
  embeddingModel: "nomic-embed-text",
  cloudEmbeddingUrl: "https://api.openai.com/v1",
  cloudEmbeddingKey: "",
  llmProvider: "gemini",
  llmModel: "gemini-2.5-flash",
  llmApiKey: "",
  llmBaseUrl: "",
  whisperEnabled: true,
  whisperDebounceMs: 800,
};

export function App() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [activeNote, setActiveNote] = useState<NoteDocument | null>(null);
  const [filter, setFilter] = useState<"all" | MasteryStatus>("all");

  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [leftWidth, setLeftWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem("wisper_left_width"));
      return Number.isFinite(saved) && saved >= 180 && saved <= 480 ? saved : 252;
    } catch {
      return 252;
    }
  });
  const [rightWidth, setRightWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem("wisper_right_width"));
      return Number.isFinite(saved) && saved >= 220 && saved <= 500 ? saved : 276;
    } catch {
      return 276;
    }
  });
  const [draggingSide, setDraggingSide] = useState<"left" | "right" | null>(null);
  const [rightTab, setRightTab] = useState<RightPanelTab>("whisper");
  const [aiMode, setAiMode] = useState<AiSubMode>("feynman");

  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shareCardOpen, setShareCardOpen] = useState(false);
  const [shareCardExcerpt, setShareCardExcerpt] = useState("");
  const [cmdJOpen, setCmdJOpen] = useState(false);
  const [saveIndicator, setSaveIndicator] = useState<"saved" | "saving">("saved");

  // Interactive step-by-step onboarding & learning guide
  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem("wisper_guide_seen_v1") !== "1";
    } catch {
      return true;
    }
  });
  const [guideStep, setGuideStep] = useState(0);
  const [guideProgress, setGuideProgress] = useState<GuideProgress>({
    search: false,
    peek: false,
    whisper: false,
    mastery: false,
    review: false,
  });

  const markGuideDone = useCallback((key: keyof GuideProgress) => {
    setGuideProgress((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, []);

  const closeGuide = useCallback(() => {
    setGuideOpen(false);
    try {
      localStorage.setItem("wisper_guide_seen_v1", "1");
    } catch {
      // ignore storage errors
    }
  }, []);

  // Inline Peek state
  const [peek, setPeek] = useState<PeekState | null>(null);

  // Whisper state
  const [whisperItems, setWhisperItems] = useState<WhisperItem[]>([]);
  const [whisperLoading, setWhisperLoading] = useState(false);

  // AI Learning Loop state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [distillResult, setDistillResult] = useState<AiDistillResult | null>(null);
  const [feynmanResult, setFeynmanResult] = useState<AiFeynmanResult | null>(null);
  const [recallResult, setRecallResult] = useState<AiRecallResult | null>(null);
  const [createdBlindspots, setCreatedBlindspots] = useState<Record<string, boolean>>({});

  const editorRef = useRef<EditorPaneHandle | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const whisperTimerRef = useRef<number | null>(null);
  const activeNoteRef = useRef<NoteDocument | null>(null);
  activeNoteRef.current = activeNote;

  // Apply Apple Light / Dark theme & Accent Color CSS variables
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const darkToneMap: Record<string, string> = {
      "#007aff": "#3B95FF",
      "#5856d6": "#7D7AFF",
      "#32ade6": "#4AC0F5",
      "#248a3d": "#34C759",
    };

    const applyTheme = () => {
      const resolved =
        settings.theme === "system"
          ? mq.matches
            ? "dark"
            : "light"
          : settings.theme;
      document.documentElement.setAttribute("data-theme", resolved);

      const accent = (settings.accentColor || "mono").trim().toLowerCase();
      if (!accent || accent === "mono" || accent === "#636366") {
        document.documentElement.style.removeProperty("--w-accent");
        document.documentElement.style.removeProperty("--w-accent-fg");
      } else {
        const tuned =
          resolved === "dark" ? (darkToneMap[accent] ?? settings.accentColor) : settings.accentColor;
        document.documentElement.style.setProperty("--w-accent", tuned);
        document.documentElement.style.setProperty("--w-accent-fg", "#FFFFFF");
      }
    };
    applyTheme();
    mq.addEventListener("change", applyTheme);
    return () => mq.removeEventListener("change", applyTheme);
  }, [settings.theme, settings.accentColor]);

  const refreshNotes = useCallback(async (selectFallback = false) => {
    const [list, folderList] = await Promise.all([
      syncAndListNotes(),
      listFolders().catch(() => [] as string[]),
    ]);
    setNotes(list);
    setFolders(folderList);
    if (selectFallback && list.length > 0 && !activeNoteRef.current) {
      const preferred =
        list.find((n) => n.title.includes("分布式锁")) ?? list[0];
      const doc = await readNote(preferred.path);
      setActiveNote(doc);
    }
    return list;
  }, []);

  // Bootstrap settings, vault notes, and external file watcher
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    (async () => {
      try {
        const s = await getSettings();
        setSettings(s);
        await refreshNotes(true);
        unlisten = await listenVaultChanged(() => {
          refreshNotes(false).catch(() => {});
        });
      } catch (err) {
        console.error("Wisper initialization error:", err);
      }
    })();
    return () => {
      if (unlisten) unlisten();
    };
  }, [refreshNotes]);

  const openNoteByPath = useCallback(async (path: string) => {
    setPeek(null);
    setAiError(null);
    setDistillResult(null);
    setFeynmanResult(null);
    setRecallResult(null);
    setCreatedBlindspots({});
    const doc = await readNote(path);
    setActiveNote(doc);
  }, []);

  // Debounced Whisper query
  const scheduleWhisper = useCallback(
    (notePath: string, paragraphText: string) => {
      if (!settings.whisperEnabled) {
        setWhisperItems([]);
        return;
      }
      if (whisperTimerRef.current) {
        window.clearTimeout(whisperTimerRef.current);
      }
      whisperTimerRef.current = window.setTimeout(async () => {
        if (!paragraphText || paragraphText.trim().length < 6) return;
        setWhisperLoading(true);
        try {
          const items = await whisperSuggest(notePath, paragraphText);
          setWhisperItems(items);
        } catch {
          // keep silent on whisper errors
        } finally {
          setWhisperLoading(false);
        }
      }, Math.max(250, settings.whisperDebounceMs || 800));
    },
    [settings.whisperEnabled, settings.whisperDebounceMs]
  );

  // Editor body edits -> debounced save to disk + update Whisper
  const handleBodyChange = useCallback(
    (newBody: string, cursorParagraph: string) => {
      const current = activeNoteRef.current;
      if (!current) return;
      const targetPath = current.path;
      setActiveNote((prev) => (prev ? { ...prev, body: newBody } : prev));
      setSaveIndicator("saving");

      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(async () => {
        try {
          const saved = await saveNote(targetPath, newBody);
          setActiveNote((prev) =>
            prev && prev.path === saved.path
              ? { ...prev, updatedAt: saved.updatedAt, links: saved.links }
              : prev
          );
          setSaveIndicator("saved");
          refreshNotes(false).catch(() => {});
        } catch {
          setSaveIndicator("saved");
        }
      }, 380);

      scheduleWhisper(targetPath, cursorParagraph);
    },
    [refreshNotes, scheduleWhisper]
  );

  const handleCursorContextChange = useCallback(
    (paragraphText: string) => {
      const current = activeNoteRef.current;
      if (!current) return;
      scheduleWhisper(current.path, paragraphText);
    },
    [scheduleWhisper]
  );

  // Inline Peek logic
  const handleRequestPeek = useCallback(
    async (targetTitle: string, anchorPos: number) => {
      markGuideDone("peek");
      // Toggle off if already peeking the exact same target
      if (peek && peek.targetTitle === targetTitle && !peek.loading) {
        setPeek(null);
        return;
      }
      setPeek({
        targetTitle,
        anchorPos,
        doc: null,
        loading: true,
        missing: false,
      });
      try {
        const doc = await findNoteByTitle(targetTitle);
        setPeek({
          targetTitle,
          anchorPos,
          doc,
          loading: false,
          missing: !doc,
        });
      } catch {
        setPeek({
          targetTitle,
          anchorPos,
          doc: null,
          loading: false,
          missing: true,
        });
      }
    },
    [peek, markGuideDone]
  );

  const handleSavePeekBody = useCallback(
    async (path: string, newBody: string) => {
      try {
        const updated = await saveNote(path, newBody);
        setPeek((prev) =>
          prev && prev.doc?.path === path ? { ...prev, doc: updated } : prev
        );
        refreshNotes(false).catch(() => {});
      } catch (err) {
        console.error("Failed to save inline peek:", err);
      }
    },
    [refreshNotes]
  );

  const handleCreateMissingPeek = useCallback(
    async (title: string) => {
      const folder = activeNoteRef.current?.folder ?? "";
      const created = await createNote(title, folder, "todo");
      await refreshNotes(false);
      setPeek((prev) =>
        prev
          ? {
              ...prev,
              doc: created,
              loading: false,
              missing: false,
            }
          : null
      );
    },
    [refreshNotes]
  );

  // Mastery status handlers
  const handleCycleMastery = useCallback(
    async (path: string) => {
      markGuideDone("mastery");
      const updated = await cycleMastery(path);
      if (activeNoteRef.current?.path === path) {
        setActiveNote(updated);
      }
      await refreshNotes(false);
    },
    [refreshNotes, markGuideDone]
  );

  const handleUpdateCurrentMastery = useCallback(
    async (status: MasteryStatus) => {
      const current = activeNoteRef.current;
      if (!current) return;
      const updated = await updateMastery(current.path, status);
      setActiveNote(updated);
      await refreshNotes(false);
    },
    [refreshNotes]
  );

  const handleCreateNote = useCallback(
    async (title: string, folder: string) => {
      const created = await createNote(title, folder, "todo");
      await refreshNotes(false);
      setActiveNote(created);
      requestAnimationFrame(() => editorRef.current?.focus());
    },
    [refreshNotes]
  );

  const handleCreateFolder = useCallback(
    async (name: string) => {
      try {
        await createFolder(name);
        await refreshNotes(false);
      } catch (err) {
        console.error("Create folder failed:", err);
      }
    },
    [refreshNotes]
  );

  const handleDeleteFolder = useCallback(
    async (name: string) => {
      try {
        await deleteFolder(name);
        const list = await refreshNotes(false);
        const current = activeNoteRef.current;
        if (current && (current.folder === name || current.folder.startsWith(`${name}/`))) {
          if (list.length > 0) {
            const doc = await readNote(list[0].path);
            setActiveNote(doc);
          } else {
            setActiveNote(null);
          }
        }
      } catch (err) {
        console.error("Delete folder failed:", err);
      }
    },
    [refreshNotes]
  );

  const handleRenameFolder = useCallback(
    async (oldName: string, newName: string) => {
      try {
        const updatedFolder = await renameFolder(oldName, newName);
        const list = await refreshNotes(false);
        const current = activeNoteRef.current;
        if (current && (current.folder === oldName || current.folder.startsWith(`${oldName}/`))) {
          const suffix = current.path.slice(oldName.length);
          const nextPath = `${updatedFolder}${suffix}`;
          const matched = list.find((n) => n.path === nextPath);
          if (matched) {
            const doc = await readNote(matched.path);
            setActiveNote(doc);
          }
        }
      } catch (err) {
        console.error("Rename folder failed:", err);
      }
    },
    [refreshNotes]
  );

  const handleMoveNote = useCallback(
    async (path: string, targetFolder: string) => {
      try {
        const moved = await moveNote(path, targetFolder);
        if (activeNoteRef.current?.path === path) {
          setActiveNote(moved);
        }
        await refreshNotes(false);
      } catch (err) {
        console.error("Move note failed:", err);
      }
    },
    [refreshNotes]
  );

  const handleDeleteNote = useCallback(
    async (path: string) => {
      await deleteNote(path);
      const list = await refreshNotes(false);
      if (activeNoteRef.current?.path === path) {
        if (list.length > 0) {
          const doc = await readNote(list[0].path);
          setActiveNote(doc);
        } else {
          setActiveNote(null);
        }
      }
    },
    [refreshNotes]
  );

  const handleRenameNote = useCallback(
    async (path: string, newTitle: string) => {
      try {
        const renamed = await renameNote(path, newTitle);
        if (activeNoteRef.current?.path === path) {
          setActiveNote(renamed);
        }
        await refreshNotes(false);
      } catch (err) {
        console.error("Rename note failed:", err);
      }
    },
    [refreshNotes]
  );

  const handleQuickAppend = useCallback(
    async (path: string, snippet: string) => {
      const updated = await appendQuickNote(path, snippet);
      if (activeNoteRef.current?.path === path) {
        setActiveNote(updated);
      }
      await refreshNotes(false);
    },
    [refreshNotes]
  );

  // AI Learning Loop actions
  const runDistillAction = useCallback(async () => {
    const current = activeNoteRef.current;
    if (!current) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await aiDistill(current.title, current.body);
      setDistillResult(res);
    } catch (err) {
      setAiError(String(err));
    } finally {
      setAiLoading(false);
    }
  }, []);

  const runFeynmanAction = useCallback(async (explanation: string) => {
    const current = activeNoteRef.current;
    if (!current) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await aiFeynmanCheck(current.title, current.body, explanation);
      setFeynmanResult(res);
    } catch (err) {
      setAiError(String(err));
    } finally {
      setAiLoading(false);
    }
  }, []);

  const runRecallAction = useCallback(async () => {
    const current = activeNoteRef.current;
    if (!current) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await aiActiveRecall(
        current.title,
        current.body,
        current.links
      );
      setRecallResult(res);
    } catch (err) {
      setAiError(String(err));
    } finally {
      setAiLoading(false);
    }
  }, []);

  const handleSelectAiAction = useCallback(
    (mode: AiSubMode) => {
      markGuideDone("review");
      setRightCollapsed(false);
      setRightTab("review");
      setAiMode(mode);
      if (mode === "distill") {
        runDistillAction();
      } else if (mode === "recall") {
        runRecallAction();
      }
    },
    [runDistillAction, runRecallAction, markGuideDone]
  );

  // One-click create ○ todo prerequisite node + insert [[WikiLink]] in active note
  const handleCreateBlindspotLink = useCallback(
    async (concept: string) => {
      const current = activeNoteRef.current;
      const folder = current?.folder ?? "";
      await createNote(concept, folder, "todo");
      if (current && !current.body.includes(`[[${concept}]]`)) {
        const nextBody = `${current.body.trimEnd()}\n\n前置概念：[[${concept}]]\n`;
        const saved = await saveNote(current.path, nextBody);
        setActiveNote(saved);
      }
      setCreatedBlindspots((prev) => ({ ...prev, [concept]: true }));
      await refreshNotes(false);
    },
    [refreshNotes]
  );

  const handleSaveSettings = useCallback(
    async (next: AppSettings) => {
      const saved = await saveSettings(next);
      setSettings(saved);
      await refreshNotes(true);
    },
    [refreshNotes]
  );

  // Global Cross-Platform Keyboard Shortcuts (PRD 5.3)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdJOpen(false);
        setSettingsOpen(false);
        setSearchOpen((prev) => {
          if (!prev) markGuideDone("search");
          return !prev;
        });
        return;
      }

      if (mod && e.key === ",") {
        e.preventDefault();
        setSearchOpen(false);
        setCmdJOpen(false);
        setSettingsOpen((prev) => !prev);
        return;
      }

      if (mod && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setSearchOpen(false);
        setCmdJOpen((prev) => !prev);
        return;
      }

      if (mod && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (activeNoteRef.current) {
          handleCycleMastery(activeNoteRef.current.path);
        }
        return;
      }

      if (mod && e.key === "[") {
        e.preventDefault();
        setLeftCollapsed((prev) => !prev);
        return;
      }

      if (mod && e.key === "]") {
        e.preventDefault();
        setRightCollapsed((prev) => !prev);
        return;
      }

      if (e.key === "Escape") {
        if (cmdJOpen) {
          setCmdJOpen(false);
        } else if (peek) {
          setPeek(null);
          editorRef.current?.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cmdJOpen, peek, handleCycleMastery]);

  const handleExportMarkdown = useCallback(async () => {
    const current = activeNoteRef.current;
    if (!current) return;
    const defaultName = `${current.title.replace(/[\\/:*?"<>|]/g, "") || "note"}.md`;
    const target = await saveExportDialog(defaultName, "Markdown", ["md"]);
    if (!target) return;
    const bytes = new TextEncoder().encode(current.body);
    await writeExportFile(target, bytes);
  }, []);

  const handleOpenShareCard = useCallback((excerpt: string) => {
    const fallback = activeNoteRef.current?.body.slice(0, 320) ?? "";
    setShareCardExcerpt(excerpt.trim() || fallback);
    setShareCardOpen(true);
  }, []);

  const startResize = useCallback(
    (side: "left" | "right", startEvent: React.MouseEvent) => {
      startEvent.preventDefault();
      const startX = startEvent.clientX;
      const initialWidth = side === "left" ? leftWidth : rightWidth;
      setDraggingSide(side);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";

      let latest = initialWidth;
      const onMove = (e: MouseEvent) => {
        const delta = e.clientX - startX;
        if (side === "left") {
          latest = Math.min(480, Math.max(180, initialWidth + delta));
          setLeftWidth(latest);
        } else {
          latest = Math.min(500, Math.max(220, initialWidth - delta));
          setRightWidth(latest);
        }
      };

      const onUp = () => {
        setDraggingSide(null);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        try {
          localStorage.setItem(
            side === "left" ? "wisper_left_width" : "wisper_right_width",
            String(Math.round(latest))
          );
        } catch {
          // ignore
        }
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [leftWidth, rightWidth]
  );

  const vaultName =
    settings.vaultPath.split(/[\\/]/).filter(Boolean).pop() ?? "Wisper Vault";

  return (
    <div className="h-screen w-screen flex overflow-hidden">
      {!leftCollapsed && (
        <>
          <SidebarLeft
            width={leftWidth}
            notes={notes}
            folders={folders}
            activePath={activeNote?.path ?? null}
            activeFolder={activeNote?.folder ?? ""}
            filter={filter}
            vaultName={vaultName}
            onFilterChange={setFilter}
            onSelectNote={openNoteByPath}
            onCycleMastery={handleCycleMastery}
            onCreateNote={handleCreateNote}
            onCreateFolder={handleCreateFolder}
            onDeleteFolder={handleDeleteFolder}
            onRenameFolder={handleRenameFolder}
            onMoveNote={handleMoveNote}
            onRenameNote={handleRenameNote}
            onDeleteNote={handleDeleteNote}
            onCollapse={() => setLeftCollapsed(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenGuide={() => {
              setGuideStep(0);
              setGuideOpen(true);
            }}
          />
          <div className="w-resizer">
            <div
              onMouseDown={(e) => startResize("left", e)}
              onDoubleClick={() => {
                setLeftWidth(252);
                try {
                  localStorage.setItem("wisper_left_width", "252");
                } catch {}
              }}
              title="拖拽调整左侧目录宽度（双击恢复默认）"
              className={`w-resizer-hit ${draggingSide === "left" ? "dragging" : ""}`}
            />
          </div>
        </>
      )}

      <EditorPane
        ref={editorRef}
        note={activeNote}
        allNotes={notes}
        leftCollapsed={leftCollapsed}
        rightCollapsed={rightCollapsed}
        peek={peek}
        cmdJOpen={cmdJOpen}
        saveIndicator={saveIndicator}
        onBodyChange={handleBodyChange}
        onCursorContextChange={handleCursorContextChange}
        onCycleMastery={() => {
          if (activeNote) handleCycleMastery(activeNote.path);
        }}
        onOpenSearch={() => {
          markGuideDone("search");
          setSearchOpen(true);
        }}
        onToggleCmdJ={() => setCmdJOpen((p) => !p)}
        onCloseCmdJ={() => setCmdJOpen(false)}
        onSelectAiAction={handleSelectAiAction}
        onExportMarkdown={handleExportMarkdown}
        onOpenShareCard={handleOpenShareCard}
        onToggleLeft={() => setLeftCollapsed((p) => !p)}
        onToggleRight={() => setRightCollapsed((p) => !p)}
        onRequestPeek={handleRequestPeek}
        onClosePeek={() => setPeek(null)}
        onSavePeekBody={handleSavePeekBody}
        onOpenPeekFull={openNoteByPath}
        onCreateMissingPeek={handleCreateMissingPeek}
      />

      {!rightCollapsed && (
        <>
          <div className="w-resizer">
            <div
              onMouseDown={(e) => startResize("right", e)}
              onDoubleClick={() => {
                setRightWidth(276);
                try {
                  localStorage.setItem("wisper_right_width", "276");
                } catch {}
              }}
              title="拖拽调整右侧面板宽度（双击恢复默认）"
              className={`w-resizer-hit ${draggingSide === "right" ? "dragging" : ""}`}
            />
          </div>
          <SidebarRight
            width={rightWidth}
            activeTab={rightTab}
          aiMode={aiMode}
          onTabChange={(tab) => {
            setRightTab(tab);
            if (tab === "whisper") markGuideDone("whisper");
            if (tab === "review") markGuideDone("review");
          }}
          onAiModeChange={setAiMode}
          onCollapse={() => setRightCollapsed(true)}
          currentNote={activeNote}
          whisperItems={whisperItems}
          whisperLoading={whisperLoading}
          onPeekWhisperItem={(item) => {
            const pos = editorRef.current?.getCursorPos() ?? 0;
            handleRequestPeek(item.title, pos);
          }}
          onJumpToHeading={(line) => editorRef.current?.jumpToLine(line)}
          aiLoading={aiLoading}
          aiError={aiError}
          distillResult={distillResult}
          feynmanResult={feynmanResult}
          recallResult={recallResult}
          onRunDistill={runDistillAction}
          onRunFeynman={runFeynmanAction}
          onRunRecall={runRecallAction}
          onCreateBlindspotLink={handleCreateBlindspotLink}
          createdBlindspots={createdBlindspots}
          onUpdateCurrentMastery={handleUpdateCurrentMastery}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </>
      )}

      <SearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onOpenNote={openNoteByPath}
        onCreateNote={(title) =>
          handleCreateNote(title, activeNote?.folder ?? "")
        }
        onQuickAppend={handleQuickAppend}
        onPeekResult={(title) => {
          const pos = editorRef.current?.getCursorPos() ?? 0;
          handleRequestPeek(title, pos);
        }}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
      />

      <ShareCardModal
        open={shareCardOpen}
        noteTitle={activeNote?.title ?? ""}
        noteFolder={activeNote?.folder ?? ""}
        initialExcerpt={shareCardExcerpt}
        onClose={() => setShareCardOpen(false)}
      />

      <InteractiveGuide
        open={guideOpen}
        step={guideStep}
        progress={guideProgress}
        onStepChange={setGuideStep}
        onClose={closeGuide}
        onActionSearch={() => {
          markGuideDone("search");
          setSearchOpen(true);
        }}
        onActionPeek={() => {
          const current = activeNoteRef.current;
          const linkTarget =
            current?.links?.[0] ??
            notes.find((n) => n.path !== current?.path)?.title ??
            "Raft 共识算法";
          const linkIdx = current?.body.indexOf(`[[${linkTarget}`) ?? -1;
          const anchor = linkIdx >= 0 ? linkIdx : editorRef.current?.getCursorPos() ?? 0;
          handleRequestPeek(linkTarget, anchor);
        }}
        onActionWhisper={() => {
          markGuideDone("whisper");
          setRightCollapsed(false);
          setRightTab("whisper");
        }}
        onActionMastery={() => {
          if (activeNoteRef.current) {
            handleCycleMastery(activeNoteRef.current.path);
          }
        }}
        onActionReview={() => {
          markGuideDone("review");
          setRightCollapsed(false);
          setRightTab("review");
        }}
      />
    </div>
  );
}
export default App;
