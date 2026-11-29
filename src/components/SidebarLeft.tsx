import { useMemo, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  PanelLeft,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
import type { MasteryStatus, NoteSummary } from "../types";
import { isMacPlatform } from "../api";
import { MasteryIcon, masteryLabel } from "./MasteryIcon";

interface SidebarLeftProps {
  notes: NoteSummary[];
  folders: string[];
  activePath: string | null;
  activeFolder: string;
  filter: "all" | MasteryStatus;
  vaultName: string;
  onFilterChange: (f: "all" | MasteryStatus) => void;
  onSelectNote: (path: string) => void;
  onCycleMastery: (path: string) => void;
  onCreateNote: (title: string, folder: string) => void;
  onCreateFolder: (name: string) => void;
  onMoveNote: (path: string, targetFolder: string) => void;
  onRenameNote: (path: string, newTitle: string) => void;
  onDeleteNote: (path: string) => void;
  onCollapse: () => void;
  onOpenSettings: () => void;
  onOpenGuide: () => void;
}

interface FolderGroup {
  name: string;
  notes: NoteSummary[];
}

export function SidebarLeft({
  notes,
  folders,
  activePath,
  activeFolder,
  filter,
  vaultName,
  onFilterChange,
  onSelectNote,
  onCycleMastery,
  onCreateNote,
  onCreateFolder,
  onMoveNote,
  onRenameNote,
  onDeleteNote,
  onCollapse,
  onOpenSettings,
  onOpenGuide,
}: SidebarLeftProps) {
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [creatingInFolder, setCreatingInFolder] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const isMac = isMacPlatform();

  const filteredNotes = useMemo(() => {
    if (filter === "all") return notes;
    return notes.filter((n) => n.status === filter);
  }, [notes, filter]);

  const groups = useMemo<FolderGroup[]>(() => {
    const map = new Map<string, NoteSummary[]>();

    // Show all existing folders (even empty ones) when viewing "all"
    if (filter === "all") {
      for (const f of folders) {
        if (f && !map.has(f)) {
          map.set(f, []);
        }
      }
    }

    for (const note of filteredNotes) {
      const key = note.folder || "未分类";
      const list = map.get(key) ?? [];
      list.push(note);
      map.set(key, list);
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => {
        if (a === "未分类") return 1;
        if (b === "未分类") return -1;
        return a.localeCompare(b, "zh-CN");
      })
      .map(([name, list]) => ({
        name,
        notes: list.sort((a, b) => a.title.localeCompare(b.title, "zh-CN")),
      }));
  }, [filteredNotes, folders, filter]);

  const toggleFolder = (name: string) => {
    setCollapsedFolders((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const submitNewNote = (folder: string) => {
    const t = newTitle.trim();
    setNewTitle("");
    setCreatingInFolder(null);
    if (t) {
      onCreateNote(t, folder === "未分类" ? "" : folder);
    }
  };

  const submitNewFolder = () => {
    const name = newFolderName.trim();
    setNewFolderName("");
    setCreatingFolder(false);
    if (name) {
      onCreateFolder(name);
    }
  };

  const submitRename = (path: string, originalTitle: string) => {
    const next = renameValue.trim();
    setRenamingPath(null);
    if (next && next !== originalTitle) {
      onRenameNote(path, next);
    }
  };

  const handleFolderDrop = (e: React.DragEvent, groupName: string) => {
    e.preventDefault();
    setDragOverFolder(null);
    const notePath = e.dataTransfer.getData("application/x-wisper-note-path");
    if (notePath) {
      const target = groupName === "未分类" ? "" : groupName;
      onMoveNote(notePath, target);
    }
  };

  const filterButtons: Array<{ id: "all" | MasteryStatus; label: string }> = [
    { id: "all", label: "全部" },
    { id: "todo", label: "待掌握" },
    { id: "learning", label: "学习中" },
    { id: "mastered", label: "已掌握" },
  ];

  return (
    <aside className="w-sidebar w-[228px] shrink-0 flex flex-col select-none h-full">
      {/* Unified Frameless Drag Header (clears macOS traffic lights) */}
      <div
        data-tauri-drag-region
        className="h-[44px] px-3 flex items-center justify-end gap-1 shrink-0"
        style={{ paddingLeft: isMac ? 78 : 12 }}
      >
        <button
          onClick={() => {
            setCreatingInFolder(null);
            setCreatingFolder(true);
            setNewFolderName("");
          }}
          title="新建分类"
          className="w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-[var(--w-hover)]"
          style={{ color: "var(--w-text-3)" }}
        >
          <FolderPlus size={14} strokeWidth={1.5} />
        </button>
        <button
          onClick={() => {
            setCreatingFolder(false);
            const target = activeFolder || "未分类";
            setCollapsedFolders((p) => ({ ...p, [target]: false }));
            setCreatingInFolder(target);
            setNewTitle("");
          }}
          title="新建笔记（支持 分类/标题）"
          className="w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-[var(--w-hover)]"
          style={{ color: "var(--w-text-3)" }}
        >
          <Plus size={14} strokeWidth={1.5} />
        </button>
        <button
          onClick={onCollapse}
          title={isMac ? "折叠侧边栏 (⌘[)" : "折叠侧边栏 (Ctrl+[)"}
          className="w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-[var(--w-hover)]"
          style={{ color: "var(--w-text-3)" }}
        >
          <PanelLeft size={14} strokeWidth={1.5} />
        </button>
      </div>

      {/* Mastery Filter Segmented Control */}
      <div className="px-3 pb-3 shrink-0">
        <div className="w-seg-track grid grid-cols-4 gap-0.5 p-[2px] rounded-[7px] text-[11.5px]">
          {filterButtons.map((btn) => {
            const active = filter === btn.id;
            return (
              <button
                key={btn.id}
                onClick={() => onFilterChange(btn.id)}
                title={btn.label}
                className={`w-seg-btn py-[3.5px] rounded-[5px] flex items-center justify-center ${
                  active ? "active" : ""
                }`}
              >
                {btn.id === "all" ? (
                  "全部"
                ) : (
                  <MasteryIcon status={btn.id} size={10.5} />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline New Category Input */}
      {creatingFolder && (
        <div className="px-3 pb-2.5">
          <input
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submitNewFolder();
              if (e.key === "Escape") setCreatingFolder(false);
            }}
            onBlur={submitNewFolder}
            placeholder="输入分类名称（如：网络协议）…"
            className="w-full h-7 px-2.5 rounded-[6px] text-[12.5px] outline-none w-hairline select-text"
            style={{ background: "var(--w-card)", color: "var(--w-text)" }}
          />
        </div>
      )}

      {/* Inline quick-create input when creating in root/未分类 (and no 未分类 group yet) */}
      {creatingInFolder === "未分类" &&
        !groups.some((g) => g.name === "未分类") && (
          <div className="px-3 pb-2.5">
            <input
              autoFocus
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitNewNote("未分类");
                if (e.key === "Escape") setCreatingInFolder(null);
              }}
              onBlur={() => submitNewNote("未分类")}
              placeholder="输入标题（或 分类/标题）…"
              className="w-full h-7 px-2.5 rounded-[6px] text-[12.5px] outline-none w-hairline select-text"
              style={{ background: "var(--w-card)", color: "var(--w-text)" }}
            />
          </div>
        )}

      {/* Directory Tree */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-3.5 text-[13px]">
        {groups.length === 0 ? (
          <div
            className="px-3 py-8 text-center text-[12px]"
            style={{ color: "var(--w-text-3)" }}
          >
            当前筛选下暂无笔记
          </div>
        ) : (
          groups.map((group) => {
            const isCollapsed = !!collapsedFolders[group.name];
            const isDragTarget = dragOverFolder === group.name;
            return (
              <div
                key={group.name}
                onDragOver={(e) => {
                  if (
                    e.dataTransfer.types.includes("application/x-wisper-note-path")
                  ) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverFolder !== group.name) {
                      setDragOverFolder(group.name);
                    }
                  }
                }}
                onDragLeave={() => {
                  if (dragOverFolder === group.name) setDragOverFolder(null);
                }}
                onDrop={(e) => handleFolderDrop(e, group.name)}
                className="rounded-[7px] transition-colors"
                style={{
                  background: isDragTarget ? "var(--w-accent-soft)" : undefined,
                  outline: isDragTarget
                    ? "1px dashed var(--w-accent-border)"
                    : "none",
                }}
              >
                <div className="group flex items-center justify-between px-2 py-1">
                  <button
                    onClick={() => toggleFolder(group.name)}
                    className="flex items-center gap-1 text-[11.5px] font-medium tracking-wide truncate"
                    style={{ color: "var(--w-text-3)" }}
                  >
                    {isCollapsed ? (
                      <ChevronRight size={11} strokeWidth={1.6} />
                    ) : (
                      <ChevronDown size={11} strokeWidth={1.6} />
                    )}
                    <span className="truncate">{group.name}</span>
                  </button>
                  <button
                    onClick={() => {
                      setCollapsedFolders((p) => ({ ...p, [group.name]: false }));
                      setCreatingInFolder(group.name);
                      setNewTitle("");
                    }}
                    title={`在「${group.name}」中新建笔记`}
                    className="opacity-0 group-hover:opacity-100 w-4 h-4 rounded flex items-center justify-center hover:bg-[var(--w-hover)] transition-opacity"
                    style={{ color: "var(--w-text-3)" }}
                  >
                    <Plus size={11} strokeWidth={1.6} />
                  </button>
                </div>

                {!isCollapsed && (
                  <div className="space-y-[2px]">
                    {creatingInFolder === group.name && (
                      <div className="px-1 py-0.5">
                        <input
                          autoFocus
                          value={newTitle}
                          onChange={(e) => setNewTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") submitNewNote(group.name);
                            if (e.key === "Escape") setCreatingInFolder(null);
                          }}
                          onBlur={() => submitNewNote(group.name)}
                          placeholder={
                            group.name === "未分类"
                              ? "输入标题（或 分类/标题）…"
                              : "新笔记标题…"
                          }
                          className="w-full h-7 px-2 rounded-[6px] text-[12.5px] outline-none w-hairline select-text"
                          style={{
                            background: "var(--w-card)",
                            color: "var(--w-text)",
                          }}
                        />
                      </div>
                    )}

                    {group.notes.length === 0 &&
                      creatingInFolder !== group.name && (
                        <div
                          className="px-3 py-1.5 text-[11.5px]"
                          style={{ color: "var(--w-text-4)" }}
                        >
                          拖入笔记或点 + 新建
                        </div>
                      )}

                    {group.notes.map((note) => {
                      const active = note.path === activePath;
                      return (
                        <div
                          key={note.path}
                          draggable={renamingPath !== note.path}
                          onDragStart={(e) => {
                            e.dataTransfer.setData(
                              "application/x-wisper-note-path",
                              note.path
                            );
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onDragEnd={() => setDragOverFolder(null)}
                          onClick={() => onSelectNote(note.path)}
                          className={`group w-tree-item px-2.5 flex items-center gap-2 cursor-pointer ${
                            active ? "active" : ""
                          }`}
                        >
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onCycleMastery(note.path);
                            }}
                            title={`当前：${masteryLabel(note.status)}（点击切换）`}
                            className="flex items-center justify-center p-0.5 -ml-0.5 rounded hover:bg-[var(--w-hover)]"
                          >
                            <MasteryIcon status={note.status} size={10.5} />
                          </button>
                          {renamingPath === note.path ? (
                            <input
                              autoFocus
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              onClick={(e) => e.stopPropagation()}
                              onKeyDown={(e) => {
                                if (e.key === "Enter")
                                  submitRename(note.path, note.title);
                                if (e.key === "Escape") setRenamingPath(null);
                              }}
                              onBlur={() => submitRename(note.path, note.title)}
                              className="flex-1 min-w-0 h-5 px-1 rounded text-[12.5px] outline-none w-hairline select-text"
                              style={{
                                background: "var(--w-card)",
                                color: "var(--w-text)",
                              }}
                            />
                          ) : (
                            <span
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                setRenamingPath(note.path);
                                setRenameValue(note.title);
                              }}
                              title="双击重命名 · 拖拽可归入其他分类"
                              className="truncate flex-1"
                            >
                              {note.title}
                            </span>
                          )}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteNote(note.path);
                            }}
                            title="删除笔记"
                            className="opacity-0 group-hover:opacity-70 hover:!opacity-100 w-5 h-5 rounded flex items-center justify-center shrink-0 transition-opacity"
                            style={{ color: "var(--w-text-3)" }}
                          >
                            <Trash2 size={11.5} strokeWidth={1.5} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Subtle Vault Footer */}
      <div
        className="h-[36px] px-3.5 w-hairline-t flex items-center justify-between text-[11.5px] shrink-0"
        style={{ color: "var(--w-text-3)" }}
      >
        <span className="truncate" title={vaultName}>
          {vaultName || "Wisper Vault"}
        </span>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={onOpenGuide}
            title="交互式使用与学习指南"
            className="w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-[var(--w-hover)] cursor-pointer"
          >
            <BookOpen size={13.5} strokeWidth={1.5} />
          </button>
          <button
            onClick={onOpenSettings}
            title={isMac ? "偏好设置 (⌘,)" : "偏好设置 (Ctrl+,)"}
            className="w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-[var(--w-hover)] cursor-pointer"
          >
            <Settings size={13.5} strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </aside>
  );
}
