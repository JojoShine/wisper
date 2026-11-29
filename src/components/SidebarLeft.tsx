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
  width: number;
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
  onDeleteFolder: (name: string) => void;
  onRenameFolder: (oldName: string, newName: string) => void;
  onMoveNote: (path: string, targetFolder: string) => void;
  onRenameNote: (path: string, newTitle: string) => void;
  onDeleteNote: (path: string) => void;
  onCollapse: () => void;
  onOpenSettings: () => void;
  onOpenGuide: () => void;
}

interface TreeFolder {
  path: string; // e.g. "KnowledgeBase/01-Learning/Databases"
  name: string; // leaf segment e.g. "Databases"
  children: TreeFolder[];
  notes: NoteSummary[];
  totalNotes: number;
}

function buildFolderTree(
  notes: NoteSummary[],
  folders: string[],
  includeEmpty: boolean
): { rootFolders: TreeFolder[]; uncategorized: NoteSummary[] } {
  const folderMap = new Map<string, TreeFolder>();
  const uncategorized: NoteSummary[] = [];

  const ensureFolder = (folderPath: string): TreeFolder => {
    const clean = folderPath.trim().replace(/^\/+|\/+$/g, "");
    const existing = folderMap.get(clean);
    if (existing) return existing;

    const parts = clean.split("/");
    const name = parts[parts.length - 1];
    const node: TreeFolder = {
      path: clean,
      name,
      children: [],
      notes: [],
      totalNotes: 0,
    };
    folderMap.set(clean, node);

    if (parts.length > 1) {
      const parentPath = parts.slice(0, -1).join("/");
      const parent = ensureFolder(parentPath);
      if (!parent.children.some((c) => c.path === clean)) {
        parent.children.push(node);
      }
    }
    return node;
  };

  if (includeEmpty) {
    for (const f of folders) {
      if (f.trim()) ensureFolder(f);
    }
  }

  for (const note of notes) {
    if (!note.folder) {
      uncategorized.push(note);
    } else {
      const node = ensureFolder(note.folder);
      node.notes.push(note);
    }
  }

  const sortAndCount = (node: TreeFolder): number => {
    node.children.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    node.notes.sort((a, b) => a.title.localeCompare(b.title, "zh-CN"));
    let total = node.notes.length;
    for (const child of node.children) {
      total += sortAndCount(child);
    }
    node.totalNotes = total;
    return total;
  };

  const rootFolders = Array.from(folderMap.values())
    .filter((f) => !f.path.includes("/"))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

  for (const root of rootFolders) {
    sortAndCount(root);
  }
  uncategorized.sort((a, b) => a.title.localeCompare(b.title, "zh-CN"));

  return { rootFolders, uncategorized };
}

export function SidebarLeft({
  width,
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
  onDeleteFolder,
  onRenameFolder,
  onMoveNote,
  onRenameNote,
  onDeleteNote,
  onCollapse,
  onOpenSettings,
  onOpenGuide,
}: SidebarLeftProps) {
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});
  const [creatingInFolder, setCreatingInFolder] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renamingFolderPath, setRenamingFolderPath] = useState<string | null>(null);
  const [renameFolderValue, setRenameFolderValue] = useState("");
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const isMac = isMacPlatform();

  const filteredNotes = useMemo(() => {
    if (filter === "all") return notes;
    return notes.filter((n) => n.status === filter);
  }, [notes, filter]);

  const { rootFolders, uncategorized } = useMemo(
    () => buildFolderTree(filteredNotes, folders, filter === "all"),
    [filteredNotes, folders, filter]
  );

  // For large vaults (e.g. imported Obsidian with 800+ notes), collapse folders by default
  // except the active note's ancestor path so the sidebar stays crisp and fast.
  const isLargeVault = notes.length > 36;

  const isFolderExpanded = (folderPath: string, depth: number): boolean => {
    if (folderPath in expandedMap) return expandedMap[folderPath];
    if (creatingInFolder === folderPath) return true;
    if (activeFolder && (activeFolder === folderPath || activeFolder.startsWith(`${folderPath}/`))) {
      return true;
    }
    return !isLargeVault && depth === 0;
  };

  const toggleFolder = (folderPath: string, depth: number) => {
    const currentlyOpen = isFolderExpanded(folderPath, depth);
    setExpandedMap((prev) => ({ ...prev, [folderPath]: !currentlyOpen }));
  };

  const submitNewNote = (folder: string) => {
    const t = newTitle.trim();
    setNewTitle("");
    setCreatingInFolder(null);
    if (t) {
      onCreateNote(t, folder === "__root__" ? "" : folder);
    }
  };

  const submitNewFolder = () => {
    const name = newFolderName.trim();
    setNewFolderName("");
    setCreatingFolder(false);
    if (name) {
      onCreateFolder(name);
      setExpandedMap((p) => ({ ...p, [name]: true }));
    }
  };

  const submitRenameNote = (path: string, originalTitle: string) => {
    const next = renameValue.trim();
    setRenamingPath(null);
    if (next && next !== originalTitle) {
      onRenameNote(path, next);
    }
  };

  const submitRenameFolder = (folderPath: string, originalLeaf: string) => {
    const next = renameFolderValue.trim();
    setRenamingFolderPath(null);
    if (next && next !== originalLeaf) {
      onRenameFolder(folderPath, next);
    }
  };

  const handleFolderDrop = (e: React.DragEvent, targetFolder: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverFolder(null);
    const notePath = e.dataTransfer.getData("application/x-wisper-note-path");
    if (notePath) {
      onMoveNote(notePath, targetFolder === "__root__" ? "" : targetFolder);
    }
  };

  const filterButtons: Array<{ id: "all" | MasteryStatus; label: string }> = [
    { id: "all", label: "全部" },
    { id: "todo", label: "待掌握" },
    { id: "learning", label: "学习中" },
    { id: "mastered", label: "已掌握" },
  ];

  const renderNoteRow = (note: NoteSummary, depth: number) => {
    const active = note.path === activePath;
    return (
      <div
        key={note.path}
        draggable={renamingPath !== note.path}
        onDragStart={(e) => {
          e.dataTransfer.setData("application/x-wisper-note-path", note.path);
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragEnd={() => setDragOverFolder(null)}
        onClick={() => onSelectNote(note.path)}
        style={{ paddingLeft: depth * 12 + 10 }}
        className={`group w-tree-item pr-2 flex items-center gap-2 cursor-pointer ${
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
          <MasteryIcon status={note.status} size={10} />
        </button>
        {renamingPath === note.path ? (
          <input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Enter") submitRenameNote(note.path, note.title);
              if (e.key === "Escape") setRenamingPath(null);
            }}
            onBlur={() => submitRenameNote(note.path, note.title)}
            className="flex-1 min-w-0 h-5 px-1 rounded text-[12.5px] outline-none w-hairline select-text"
            style={{ background: "var(--w-card)", color: "var(--w-text)" }}
          />
        ) : (
          <span
            onDoubleClick={(e) => {
              e.stopPropagation();
              setRenamingPath(note.path);
              setRenameValue(note.title);
            }}
            title={`${note.title}（双击重命名 · 拖拽归类）`}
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
          className="opacity-0 group-hover:opacity-70 hover:!opacity-100 w-5 h-5 rounded flex items-center justify-center shrink-0 transition-opacity cursor-pointer"
          style={{ color: "var(--w-text-3)" }}
        >
          <Trash2 size={11.5} strokeWidth={1.5} />
        </button>
      </div>
    );
  };

  const renderFolderNode = (node: TreeFolder, depth: number) => {
    const expanded = isFolderExpanded(node.path, depth);
    const isDragTarget = dragOverFolder === node.path;
    const isConfirming = confirmDeleteFolder === node.path;

    return (
      <div
        key={node.path}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("application/x-wisper-note-path")) {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = "move";
            if (dragOverFolder !== node.path) setDragOverFolder(node.path);
          }
        }}
        onDragLeave={(e) => {
          e.stopPropagation();
          if (dragOverFolder === node.path) setDragOverFolder(null);
        }}
        onDrop={(e) => handleFolderDrop(e, node.path)}
        className="rounded-[6px] transition-colors"
        style={{
          background: isDragTarget ? "var(--w-accent-soft)" : undefined,
          outline: isDragTarget ? "1px dashed var(--w-accent-border)" : "none",
        }}
      >
        {/* Folder Header Row */}
        <div
          className="group flex items-center justify-between gap-1 py-[4px] pr-1.5 rounded-[6px] hover:bg-[var(--w-hover)] transition-colors"
          style={{ paddingLeft: depth * 12 + 6 }}
        >
          {renamingFolderPath === node.path ? (
            <input
              autoFocus
              value={renameFolderValue}
              onChange={(e) => setRenameFolderValue(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitRenameFolder(node.path, node.name);
                if (e.key === "Escape") setRenamingFolderPath(null);
              }}
              onBlur={() => submitRenameFolder(node.path, node.name)}
              className="flex-1 min-w-0 h-5 px-1.5 rounded text-[12px] outline-none w-hairline select-text"
              style={{ background: "var(--w-card)", color: "var(--w-text)" }}
            />
          ) : (
            <button
              onClick={() => toggleFolder(node.path, depth)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                setRenamingFolderPath(node.path);
                setRenameFolderValue(node.name);
              }}
              title={`${node.path}（单击折叠 · 双击重命名）`}
              className="flex items-center gap-1 text-[12px] font-medium truncate flex-1 min-w-0 text-left cursor-pointer"
              style={{ color: depth === 0 ? "var(--w-text-2)" : "var(--w-text-3)" }}
            >
              {expanded ? (
                <ChevronDown size={11} strokeWidth={1.6} className="shrink-0 opacity-75" />
              ) : (
                <ChevronRight size={11} strokeWidth={1.6} className="shrink-0 opacity-75" />
              )}
              <span className="truncate">{node.name}</span>
              {!expanded && node.totalNotes > 0 && (
                <span
                  className="text-[10.5px] font-normal ml-1 shrink-0"
                  style={{ color: "var(--w-text-4)" }}
                >
                  {node.totalNotes}
                </span>
              )}
            </button>
          )}

          {isConfirming ? (
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmDeleteFolder(null);
                  onDeleteFolder(node.path);
                }}
                className="px-1.5 py-[1px] rounded text-[10.5px] font-medium cursor-pointer"
                style={{ background: "var(--w-red)", color: "#FFFFFF" }}
              >
                删
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmDeleteFolder(null);
                }}
                className="px-1.5 py-[1px] rounded text-[10.5px] cursor-pointer"
                style={{ background: "var(--w-hover)", color: "var(--w-text-3)" }}
              >
                取消
              </button>
            </div>
          ) : (
            <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 shrink-0 transition-opacity">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setExpandedMap((p) => ({ ...p, [node.path]: true }));
                  setCreatingInFolder(node.path);
                  setNewTitle("");
                }}
                title={`在「${node.name}」下新建笔记`}
                className="w-4 h-4 rounded flex items-center justify-center hover:bg-[var(--w-active)] cursor-pointer"
                style={{ color: "var(--w-text-3)" }}
              >
                <Plus size={11} strokeWidth={1.6} />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (node.totalNotes === 0 && node.children.length === 0) {
                    onDeleteFolder(node.path);
                  } else {
                    setConfirmDeleteFolder(node.path);
                  }
                }}
                title={`删除分类「${node.name}」`}
                className="w-4 h-4 rounded flex items-center justify-center hover:bg-[var(--w-active)] cursor-pointer"
                style={{ color: "var(--w-text-3)" }}
              >
                <Trash2 size={10.5} strokeWidth={1.5} />
              </button>
            </div>
          )}
        </div>

        {/* Children & Notes */}
        {expanded && (
          <div className="space-y-[1px] mt-[1px]">
            {creatingInFolder === node.path && (
              <div style={{ paddingLeft: (depth + 1) * 12 + 6 }} className="pr-1.5 py-0.5">
                <input
                  autoFocus
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") submitNewNote(node.path);
                    if (e.key === "Escape") setCreatingInFolder(null);
                  }}
                  onBlur={() => submitNewNote(node.path)}
                  placeholder="新笔记标题…"
                  className="w-full h-7 px-2 rounded-[6px] text-[12.5px] outline-none w-hairline select-text"
                  style={{ background: "var(--w-card)", color: "var(--w-text)" }}
                />
              </div>
            )}

            {node.children.map((child) => renderFolderNode(child, depth + 1))}
            {node.notes.map((n) => renderNoteRow(n, depth + 1))}

            {node.children.length === 0 &&
              node.notes.length === 0 &&
              creatingInFolder !== node.path && (
                <div
                  style={{
                    paddingLeft: (depth + 1) * 12 + 10,
                    color: "var(--w-text-4)",
                  }}
                  className="py-1 text-[11px]"
                >
                  空分类 · 拖入或点 +
                </div>
              )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      style={{ width }}
      className="w-sidebar shrink-0 flex flex-col select-none h-full"
    >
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
          className="w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-[var(--w-hover)] cursor-pointer"
          style={{ color: "var(--w-text-3)" }}
        >
          <FolderPlus size={14} strokeWidth={1.5} />
        </button>
        <button
          onClick={() => {
            setCreatingFolder(false);
            const target = activeFolder || "__root__";
            if (activeFolder) {
              setExpandedMap((p) => ({ ...p, [activeFolder]: true }));
            }
            setCreatingInFolder(target);
            setNewTitle("");
          }}
          title="新建笔记（支持 分类/标题）"
          className="w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-[var(--w-hover)] cursor-pointer"
          style={{ color: "var(--w-text-3)" }}
        >
          <Plus size={14} strokeWidth={1.5} />
        </button>
        <button
          onClick={onCollapse}
          title={isMac ? "折叠侧边栏 (⌘[)" : "折叠侧边栏 (Ctrl+[)"}
          className="w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-[var(--w-hover)] cursor-pointer"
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
                className={`w-seg-btn py-[3.5px] rounded-[5px] flex items-center justify-center cursor-pointer ${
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
            placeholder="输入分类名（如：网络协议）…"
            className="w-full h-7 px-2.5 rounded-[6px] text-[12.5px] outline-none w-hairline select-text"
            style={{ background: "var(--w-card)", color: "var(--w-text)" }}
          />
        </div>
      )}

      {/* Inline Root Note Input */}
      {creatingInFolder === "__root__" && (
        <div className="px-3 pb-2.5">
          <input
            autoFocus
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submitNewNote("__root__");
              if (e.key === "Escape") setCreatingInFolder(null);
            }}
            onBlur={() => submitNewNote("__root__")}
            placeholder="输入标题（或 分类/标题）…"
            className="w-full h-7 px-2.5 rounded-[6px] text-[12.5px] outline-none w-hairline select-text"
            style={{ background: "var(--w-card)", color: "var(--w-text)" }}
          />
        </div>
      )}

      {/* Recursive Directory Tree */}
      <div
        className="flex-1 overflow-y-auto px-2 pb-4 space-y-1 text-[13px]"
        onClick={() => {
          if (confirmDeleteFolder) setConfirmDeleteFolder(null);
        }}
      >
        {rootFolders.length === 0 && uncategorized.length === 0 ? (
          <div
            className="px-3 py-8 text-center text-[12px]"
            style={{ color: "var(--w-text-3)" }}
          >
            当前筛选下暂无笔记
          </div>
        ) : (
          <>
            {rootFolders.map((folder) => renderFolderNode(folder, 0))}

            {uncategorized.length > 0 && (
              <div
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes("application/x-wisper-note-path")) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverFolder !== "__root__") setDragOverFolder("__root__");
                  }
                }}
                onDragLeave={() => {
                  if (dragOverFolder === "__root__") setDragOverFolder(null);
                }}
                onDrop={(e) => handleFolderDrop(e, "__root__")}
                className="pt-2 mt-2 w-hairline-t space-y-[1px]"
              >
                <div
                  className="px-2 py-1 text-[11px] font-medium"
                  style={{ color: "var(--w-text-4)" }}
                >
                  未分类
                </div>
                {uncategorized.map((n) => renderNoteRow(n, 0))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Subtle Vault Footer */}
      <div
        className="h-[36px] px-3.5 w-hairline-t flex items-center justify-between text-[11.5px] shrink-0"
        style={{ color: "var(--w-text-3)" }}
      >
        <span className="truncate" title={`${vaultName} · ${notes.length} 篇笔记`}>
          {vaultName || "Wisper Vault"}{" "}
          <span style={{ color: "var(--w-text-4)" }}>· {notes.length}</span>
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
