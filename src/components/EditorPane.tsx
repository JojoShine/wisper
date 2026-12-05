import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import {
  EditorState,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  WidgetType,
  drawSelection,
  keymap,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import {
  autocompletion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  AlignLeft,
  FileText,
  HelpCircle,
  Image as ImageIcon,
  PanelLeft,
  PanelRight,
  Paperclip,
  PenLine,
  Search,
  Share,
  Sparkles,
} from "lucide-react";
import type {
  AiSubMode,
  NoteDocument,
  NoteSummary,
} from "../types";
import {
  importAttachmentFile,
  isMacPlatform,
  openVaultAttachment,
  pickAttachmentFiles,
  saveAttachmentBytes,
} from "../api";
import { MasteryIcon, masteryLabel } from "./MasteryIcon";
import {
  appleEditorTheme,
  markdownLivePreviewField,
  refreshThemeEffect,
  setCurrentNotePathForAssets,
} from "../editor/markdownLivePreview";

export interface PeekState {
  targetTitle: string;
  anchorPos: number;
  doc: NoteDocument | null;
  loading: boolean;
  missing: boolean;
}

export interface EditorPaneHandle {
  focus: () => void;
  jumpToLine: (lineNumber: number) => void;
  insertTextAtCursor: (text: string) => void;
  triggerPeekAtCursor: () => string | null;
  getCursorPos: () => number;
  getSelectionOrParagraph: () => string;
}

interface EditorPaneProps {
  note: NoteDocument | null;
  allNotes: NoteSummary[];
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  peek: PeekState | null;
  cmdJOpen: boolean;
  saveIndicator: "saved" | "saving";
  onBodyChange: (newBody: string, cursorParagraph: string) => void;
  onCursorContextChange: (paragraphText: string) => void;
  onCycleMastery: () => void;
  onOpenSearch: () => void;
  onToggleCmdJ: () => void;
  onCloseCmdJ: () => void;
  onSelectAiAction: (mode: AiSubMode) => void;
  onExportMarkdown: () => void;
  onOpenShareCard: (excerpt: string) => void;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onRequestPeek: (targetTitle: string, anchorPos: number) => void;
  onClosePeek: () => void;
  onSavePeekBody: (path: string, newBody: string) => void;
  onOpenPeekFull: (path: string) => void;
  onCreateMissingPeek: (title: string) => void;
}

// StateEffect to update the inline peek widget inside CodeMirror 6
interface PeekWidgetPayload {
  anchorPos: number;
  title: string;
  folder: string;
  status: string;
  path: string | null;
  body: string;
  loading: boolean;
  missing: boolean;
}

const setPeekEffect = StateEffect.define<PeekWidgetPayload | null>();

interface PeekCallbacks {
  onSave: (path: string, body: string) => void;
  onClose: () => void;
  onOpenFull: (path: string) => void;
  onCreateMissing: (title: string) => void;
}

class InlinePeekWidget extends WidgetType {
  constructor(
    readonly payload: PeekWidgetPayload,
    readonly callbacks: PeekCallbacks
  ) {
    super();
  }

  eq(other: InlinePeekWidget) {
    return (
      other.payload.title === this.payload.title &&
      other.payload.path === this.payload.path &&
      other.payload.loading === this.payload.loading &&
      other.payload.missing === this.payload.missing &&
      other.payload.anchorPos === this.payload.anchorPos
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "w-peek my-4 px-5 py-4 select-text";
    wrap.style.fontFamily = "var(--w-font-sans)";

    // Header row
    const header = document.createElement("div");
    header.className =
      "flex items-center justify-between pb-2.5 mb-2.5 w-hairline-b";

    const left = document.createElement("div");
    left.className = "flex items-center gap-2 text-[12px] font-medium";
    left.style.color = "var(--w-text)";

    const dot = document.createElement("span");
    dot.textContent =
      this.payload.status === "mastered"
        ? "●"
        : this.payload.status === "learning"
        ? "◐"
        : "○";
    dot.style.fontSize = "10px";
    dot.style.color = "var(--w-text-3)";

    const titleEl = document.createElement("span");
    titleEl.textContent = this.payload.title;

    left.appendChild(dot);
    left.appendChild(titleEl);

    if (this.payload.folder) {
      const folderEl = document.createElement("span");
      folderEl.textContent = this.payload.folder;
      folderEl.className = "font-normal text-[11px]";
      folderEl.style.color = "var(--w-text-4)";
      left.appendChild(folderEl);
    }

    const right = document.createElement("div");
    right.className = "flex items-center gap-2.5 text-[11px]";
    right.style.color = "var(--w-text-3)";

    if (this.payload.path) {
      const statusLabel = document.createElement("span");
      statusLabel.textContent = "可就地编辑";
      right.appendChild(statusLabel);

      const openBtn = document.createElement("button");
      openBtn.textContent = "打开 ↗";
      openBtn.className = "cursor-pointer hover:underline";
      openBtn.style.color = "var(--w-accent)";
      openBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.payload.path) this.callbacks.onOpenFull(this.payload.path);
      };
      right.appendChild(openBtn);
    }

    const escBtn = document.createElement("button");
    escBtn.textContent = "Esc";
    escBtn.className = "w-kbd cursor-pointer";
    escBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onClose();
      view.focus();
    };
    right.appendChild(escBtn);

    header.appendChild(left);
    header.appendChild(right);
    wrap.appendChild(header);

    // Body area
    if (this.payload.loading) {
      const loading = document.createElement("div");
      loading.textContent = "正在透视加载…";
      loading.className = "text-[12.5px] py-2";
      loading.style.color = "var(--w-text-3)";
      wrap.appendChild(loading);
    } else if (this.payload.missing || !this.payload.path) {
      const emptyBox = document.createElement("div");
      emptyBox.className = "flex items-center justify-between gap-3 py-1";

      const msg = document.createElement("span");
      msg.textContent = `尚未创建「${this.payload.title}」笔记`;
      msg.className = "text-[12.5px]";
      msg.style.color = "var(--w-text-3)";

      const createBtn = document.createElement("button");
      createBtn.textContent = "+ 创建 ○ 待掌握节点";
      createBtn.className =
        "px-2.5 py-1 rounded-[6px] text-[11.5px] font-medium cursor-pointer";
      createBtn.style.background = "var(--w-accent-soft)";
      createBtn.style.color = "var(--w-accent)";
      createBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onCreateMissing(this.payload.title);
      };

      emptyBox.appendChild(msg);
      emptyBox.appendChild(createBtn);
      wrap.appendChild(emptyBox);
    } else {
      const ta = document.createElement("textarea");
      ta.value = this.payload.body;
      ta.rows = Math.min(12, Math.max(3, this.payload.body.split("\n").length + 1));
      ta.className =
        "w-full bg-transparent outline-none resize-none text-[13.5px] leading-[1.72]";
      ta.style.color = "var(--w-text-2)";
      ta.style.fontFamily = "var(--w-font-sans)";

      let saveTimer: number | null = null;
      const targetPath = this.payload.path;

      const autoResize = () => {
        ta.style.height = "auto";
        ta.style.height = `${Math.min(340, ta.scrollHeight)}px`;
      };

      ta.addEventListener("input", () => {
        autoResize();
        if (saveTimer) window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => {
          this.callbacks.onSave(targetPath, ta.value);
        }, 450);
      });

      ta.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          if (saveTimer) {
            window.clearTimeout(saveTimer);
            this.callbacks.onSave(targetPath, ta.value);
          }
          this.callbacks.onClose();
          view.focus();
        }
      });

      wrap.appendChild(ta);
      requestAnimationFrame(() => {
        autoResize();
        ta.focus();
      });
    }

    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function createPeekField(callbacksRef: React.MutableRefObject<PeekCallbacks>) {
  return StateField.define<DecorationSet>({
    create() {
      return Decoration.none;
    },
    update(deco, tr) {
      let next = deco.map(tr.changes);
      for (const eff of tr.effects) {
        if (eff.is(setPeekEffect)) {
          if (!eff.value) {
            next = Decoration.none;
          } else {
            const safePos = Math.min(eff.value.anchorPos, tr.state.doc.length);
            const lineEnd = tr.state.doc.lineAt(safePos).to;
            const widget = Decoration.widget({
              widget: new InlinePeekWidget(eff.value, callbacksRef.current),
              block: true,
              side: 1,
            });
            next = Decoration.set([widget.range(lineEnd)]);
          }
        }
      }
      return next;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}

function findWikilinkAtPos(state: EditorState, pos: number): string | null {
  const line = state.doc.lineAt(pos);
  const offset = pos - line.from;
  const wikiRe = /\[\[([^\]\n]+)\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = wikiRe.exec(line.text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (offset >= start && offset <= end) {
      return m[1].split("|")[0].trim();
    }
  }
  return null;
}

function getParagraphAroundPos(state: EditorState, pos: number): string {
  const line = state.doc.lineAt(Math.min(pos, state.doc.length));
  let startLine = line.number;
  let endLine = line.number;
  while (startLine > 1 && state.doc.line(startLine - 1).text.trim() !== "") {
    startLine--;
  }
  while (
    endLine < state.doc.lines &&
    state.doc.line(endLine + 1).text.trim() !== ""
  ) {
    endLine++;
  }
  const lines: string[] = [];
  for (let i = startLine; i <= endLine; i++) {
    lines.push(state.doc.line(i).text);
  }
  const para = lines.join("\n").trim();
  return para.length >= 10 ? para : state.doc.toString().slice(0, 400);
}

export const EditorPane = forwardRef<EditorPaneHandle, EditorPaneProps>(
  function EditorPane(
    {
      note,
      allNotes,
      leftCollapsed,
      rightCollapsed,
      peek,
      cmdJOpen,
      saveIndicator,
      onBodyChange,
      onCursorContextChange,
      onCycleMastery,
      onOpenSearch,
      onToggleCmdJ,
      onCloseCmdJ,
      onSelectAiAction,
      onExportMarkdown,
      onOpenShareCard,
      onToggleLeft,
      onToggleRight,
      onRequestPeek,
      onClosePeek,
      onSavePeekBody,
      onOpenPeekFull,
      onCreateMissingPeek,
    },
    ref
  ) {
    const scrollContainerRef = useRef<HTMLDivElement | null>(null);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const [shareMenuOpen, setShareMenuOpen] = useState(false);
    const allNotesRef = useRef(allNotes);
    allNotesRef.current = allNotes;
    const notePathRef = useRef(note?.path);
    notePathRef.current = note?.path;

    const latestCallbacksRef = useRef({
      onBodyChange,
      onCursorContextChange,
      onRequestPeek,
      onClosePeek,
    });
    latestCallbacksRef.current = {
      onBodyChange,
      onCursorContextChange,
      onRequestPeek,
      onClosePeek,
    };

    const peekCallbacksRef = useRef<PeekCallbacks>({
      onSave: onSavePeekBody,
      onClose: onClosePeek,
      onOpenFull: onOpenPeekFull,
      onCreateMissing: onCreateMissingPeek,
    });
    peekCallbacksRef.current = {
      onSave: onSavePeekBody,
      onClose: onClosePeek,
      onOpenFull: onOpenPeekFull,
      onCreateMissing: onCreateMissingPeek,
    };

    const isMac = isMacPlatform();

    useImperativeHandle(ref, () => ({
      focus() {
        viewRef.current?.focus();
      },
      jumpToLine(lineNumber: number) {
        const view = viewRef.current;
        if (!view) return;
        const clamped = Math.max(1, Math.min(lineNumber, view.state.doc.lines));
        const line = view.state.doc.line(clamped);
        view.dispatch({
          selection: { anchor: line.from },
          effects: EditorView.scrollIntoView(line.from, { y: "start", yMargin: 48 }),
        });
        view.focus();
      },
      insertTextAtCursor(text: string) {
        const view = viewRef.current;
        if (!view) return;
        const pos = view.state.selection.main.head;
        view.dispatch({
          changes: { from: pos, to: pos, insert: text },
          selection: { anchor: pos + text.length },
        });
        view.focus();
      },
      triggerPeekAtCursor() {
        const view = viewRef.current;
        if (!view) return null;
        const pos = view.state.selection.main.head;
        const link = findWikilinkAtPos(view.state, pos);
        if (link) {
          latestCallbacksRef.current.onRequestPeek(link, pos);
          return link;
        }
        return null;
      },
      getCursorPos() {
        return viewRef.current?.state.selection.main.head ?? 0;
      },
      getSelectionOrParagraph() {
        const view = viewRef.current;
        if (!view) return "";
        const sel = view.state.selection.main;
        if (!sel.empty) {
          return view.state.doc.sliceString(sel.from, sel.to).trim();
        }
        return getParagraphAroundPos(view.state, sel.head);
      },
    }));

    const insertMarkdownAt = (view: EditorView, text: string, pos?: number) => {
      const insertPos = pos ?? view.state.selection.main.head;
      view.dispatch({
        changes: { from: insertPos, to: insertPos, insert: text },
        selection: { anchor: insertPos + text.length },
      });
      view.focus();
    };

    const handlePickAttachments = async () => {
      const view = viewRef.current;
      if (!view) return;
      const paths = await pickAttachmentFiles();
      if (paths.length === 0) return;
      const snippets: string[] = [];
      for (const p of paths) {
        try {
          const saved = await importAttachmentFile(p);
          snippets.push(
            saved.isImage
              ? `\n![${saved.fileName}](${saved.relPath})\n`
              : `[${saved.fileName}](${saved.relPath})`
          );
        } catch (err) {
          console.error("Import attachment failed:", err);
        }
      }
      if (snippets.length > 0) {
        insertMarkdownAt(view, snippets.join("\n"));
      }
    };

    // Mount / switch CodeMirror document when active note path changes
    useEffect(() => {
      if (!containerRef.current || !note) return;

      // Always reset scroll position to exact top when opening a note
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
      setCurrentNotePathForAssets(note.path);
      setShareMenuOpen(false);

      const wikilinkCompletion = (
        context: CompletionContext
      ): CompletionResult | null => {
        const before = context.matchBefore(/\[\[[^\]\n]*/);
        if (!before) return null;
        const typed = before.text.slice(2).toLowerCase();
        const options = allNotesRef.current
          .filter(
            (n) =>
              !typed ||
              n.title.toLowerCase().includes(typed) ||
              n.folder.toLowerCase().includes(typed)
          )
          .slice(0, 10)
          .map((n) => ({
            label: n.title,
            detail: n.folder || "根目录",
            apply: (view: EditorView, _completion: unknown, from: number, to: number) => {
              const after = view.state.doc.sliceString(to, to + 2);
              const insert = after === "]]" ? n.title : `${n.title}]]`;
              view.dispatch({
                changes: { from, to, insert },
                selection: {
                  anchor: from + insert.length + (after === "]]" ? 2 : 0),
                },
              });
            },
          }));
        return {
          from: before.from + 2,
          options,
        };
      };

      const peekField = createPeekField(peekCallbacksRef);

      const state = EditorState.create({
        doc: note.body,
        extensions: [
          history(),
          drawSelection(),
          appleEditorTheme,
          markdown(),
          EditorView.lineWrapping,
          markdownLivePreviewField,
          peekField,
          autocompletion({
            override: [wikilinkCompletion],
            activateOnTyping: true,
          }),
          keymap.of([
            {
              key: "Alt-Space",
              run: (view) => {
                const pos = view.state.selection.main.head;
                const link = findWikilinkAtPos(view.state, pos);
                if (link) {
                  latestCallbacksRef.current.onRequestPeek(link, pos);
                  return true;
                }
                return false;
              },
            },
            {
              key: "Escape",
              run: () => {
                latestCallbacksRef.current.onClosePeek();
                return false;
              },
            },
            ...defaultKeymap,
            ...historyKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const newBody = update.state.doc.toString();
              const para = getParagraphAroundPos(
                update.state,
                update.state.selection.main.head
              );
              latestCallbacksRef.current.onBodyChange(newBody, para);
            } else if (update.selectionSet) {
              const para = getParagraphAroundPos(
                update.state,
                update.state.selection.main.head
              );
              latestCallbacksRef.current.onCursorContextChange(para);
            }
          }),
          EditorView.domEventHandlers({
            click: (event, view) => {
              const target = event.target as HTMLElement | null;
              const linkEl = target?.closest?.("[data-wikilink]") as HTMLElement | null;
              if (linkEl) {
                const linkTitle = linkEl.getAttribute("data-wikilink");
                if (linkTitle) {
                  const pos = view.posAtDOM(linkEl);
                  latestCallbacksRef.current.onRequestPeek(linkTitle, pos);
                  return true;
                }
              }
              const extEl = target?.closest?.("[data-external-link]") as HTMLElement | null;
              if (extEl) {
                const url = extEl.getAttribute("data-external-link");
                if (url && (event.metaKey || event.ctrlKey || !view.hasFocus)) {
                  openUrl(url).catch(() => window.open(url, "_blank"));
                  return true;
                }
              }
              const attEl = target?.closest?.("[data-local-attachment]") as HTMLElement | null;
              if (attEl) {
                const assetRef = attEl.getAttribute("data-local-attachment");
                if (assetRef) {
                  openVaultAttachment(assetRef, notePathRef.current).catch((err) =>
                    console.error("Open attachment failed:", err)
                  );
                  return true;
                }
              }
              return false;
            },
            paste: (event, view) => {
              const items = event.clipboardData?.items;
              if (!items) return false;
              const imageFiles: File[] = [];
              for (let i = 0; i < items.length; i++) {
                const item = items[i];
                if (item.kind === "file" && item.type.startsWith("image/")) {
                  const f = item.getAsFile();
                  if (f) imageFiles.push(f);
                }
              }
              if (imageFiles.length === 0) return false;
              event.preventDefault();
              (async () => {
                for (const file of imageFiles) {
                  const buf = new Uint8Array(await file.arrayBuffer());
                  const ext = file.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
                  const name = file.name && file.name !== "image.png" ? file.name : `image.${ext}`;
                  const saved = await saveAttachmentBytes(name, buf);
                  insertMarkdownAt(view, `\n![${saved.fileName}](${saved.relPath})\n`);
                }
              })().catch((err) => console.error("Paste image failed:", err));
              return true;
            },
            dragover: (event) => {
              if (
                event.dataTransfer?.types.includes("application/x-wisper-link") ||
                event.dataTransfer?.types.includes("Files")
              ) {
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
                return true;
              }
              return false;
            },
            drop: (event, view) => {
              const linkTitle = event.dataTransfer?.getData("application/x-wisper-link");
              if (linkTitle) {
                event.preventDefault();
                const dropPos =
                  view.posAtCoords({ x: event.clientX, y: event.clientY }) ??
                  view.state.selection.main.head;
                insertMarkdownAt(view, `[[${linkTitle}]]`, dropPos);
                return true;
              }
              const droppedFiles = event.dataTransfer?.files;
              if (droppedFiles && droppedFiles.length > 0) {
                event.preventDefault();
                const dropPos =
                  view.posAtCoords({ x: event.clientX, y: event.clientY }) ??
                  view.state.selection.main.head;
                const filesArr = Array.from(droppedFiles);
                (async () => {
                  const parts: string[] = [];
                  for (const file of filesArr) {
                    const buf = new Uint8Array(await file.arrayBuffer());
                    const saved = await saveAttachmentBytes(file.name || "attachment", buf);
                    parts.push(
                      saved.isImage
                        ? `\n![${saved.fileName}](${saved.relPath})\n`
                        : `[${saved.fileName}](${saved.relPath})`
                    );
                  }
                  if (parts.length > 0) {
                    insertMarkdownAt(view, parts.join("\n"), dropPos);
                  }
                })().catch((err) => console.error("Drop attachment failed:", err));
                return true;
              }
              return false;
            },
          }),
        ],
      });

      const view = new EditorView({
        state,
        parent: containerRef.current,
      });
      viewRef.current = view;

      // Notify initial paragraph for Whisper
      latestCallbacksRef.current.onCursorContextChange(
        getParagraphAroundPos(view.state, 0)
      );

      // Re-render theme-dependent widgets (e.g. Mermaid) when Light/Dark switches
      const observer = new MutationObserver(() => {
        const theme =
          document.documentElement.getAttribute("data-theme") ?? "light";
        view.dispatch({ effects: refreshThemeEffect.of(theme) });
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });

      return () => {
        observer.disconnect();
        view.destroy();
        viewRef.current = null;
      };
    }, [note?.path]);

    // Keep editor synced when note body updates externally (e.g., Shift+Enter quick append or blindspot insert)
    useEffect(() => {
      const view = viewRef.current;
      if (!view || !note) return;
      const current = view.state.doc.toString();
      if (current !== note.body) {
        view.dispatch({
          changes: { from: 0, to: current.length, insert: note.body },
        });
      }
    }, [note?.body]);

    // Sync Inline Peek state into CodeMirror decoration
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      if (!peek) {
        view.dispatch({ effects: setPeekEffect.of(null) });
        return;
      }
      view.dispatch({
        effects: setPeekEffect.of({
          anchorPos: peek.anchorPos,
          title: peek.doc?.title ?? peek.targetTitle,
          folder: peek.doc?.folder ?? "",
          status: peek.doc?.status ?? "todo",
          path: peek.doc?.path ?? null,
          body: peek.doc?.body ?? "",
          loading: peek.loading,
          missing: peek.missing,
        }),
      });
    }, [peek]);

    return (
      <main
        className="flex-1 flex flex-col min-w-0 h-full relative"
        style={{ background: "var(--w-bg)" }}
      >
        {/* Minimal Unified Frameless Top Bar */}
        <header
          data-tauri-drag-region
          className="h-[44px] px-5 flex items-center justify-between shrink-0 select-none"
          style={{
            paddingLeft: leftCollapsed && isMac ? 84 : 20,
          }}
        >
          <div className="flex items-center gap-2 text-[12px] min-w-0">
            {leftCollapsed && (
              <button
                onClick={onToggleLeft}
                title={isMac ? "展开侧边栏 (⌘[)" : "展开侧边栏 (Ctrl+[)"}
                className="w-6 h-6 rounded-md flex items-center justify-center hover:bg-[var(--w-hover)] mr-1"
                style={{ color: "var(--w-text-3)" }}
              >
                <PanelLeft size={14} strokeWidth={1.5} />
              </button>
            )}

            {note && (
              <>
                <span className="truncate" style={{ color: "var(--w-text-3)" }}>
                  {note.folder || "根目录"}
                </span>
                <span style={{ color: "var(--w-text-4)" }}>/</span>
                <button
                  onClick={onCycleMastery}
                  aria-keyshortcuts={isMac ? "Meta+Shift+S" : "Control+Shift+S"}
                  title={
                    isMac
                      ? "点击或按 ⌘⇧S 切换掌握度"
                      : "点击或按 Ctrl+Shift+S 切换掌握度"
                  }
                  className="inline-flex flex-wrap items-center gap-x-1.5 px-2 py-[2px] rounded-full transition-colors hover:bg-[var(--w-hover)]"
                  style={{ color: "var(--w-text-2)" }}
                >
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <MasteryIcon status={note.status} size={10} />
                    {masteryLabel(note.status)}
                  </span>
                  <kbd className="w-kbd whitespace-nowrap" aria-hidden="true">
                    {isMac ? "⌘⇧S" : "Ctrl+⇧S"}
                  </kbd>
                </button>
                <span
                  className="text-[11px] ml-1 transition-opacity"
                  style={{
                    color: "var(--w-text-4)",
                    opacity: saveIndicator === "saving" ? 1 : 0,
                  }}
                >
                  保存中…
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0 relative">
            {note && (
              <>
                <button
                  onClick={handlePickAttachments}
                  title="插入图片或附件（自动存至 assets 目录，也支持直接 ⌘V 贴图）"
                  className="w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-[var(--w-hover)] cursor-pointer"
                  style={{ color: "var(--w-text-3)" }}
                >
                  <Paperclip size={13.5} strokeWidth={1.5} />
                </button>

                <button
                  onClick={() => {
                    onCloseCmdJ();
                    setShareMenuOpen((p) => !p);
                  }}
                  title="分享整篇笔记 (.md) 或概念卡片 (.png)"
                  className="w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-[var(--w-hover)] cursor-pointer"
                  style={{
                    color: shareMenuOpen ? "var(--w-text)" : "var(--w-text-3)",
                    background: shareMenuOpen ? "var(--w-active)" : undefined,
                  }}
                >
                  <Share size={13.5} strokeWidth={1.5} />
                </button>
              </>
            )}

            <button
              onClick={onOpenSearch}
              title={isMac ? "全局混合检索 (⌘K)" : "全局混合检索 (Ctrl+K)"}
              className="h-[26px] px-2.5 rounded-md flex items-center gap-1.5 text-[11.5px] transition-colors hover:bg-[var(--w-hover)] cursor-pointer"
              style={{ color: "var(--w-text-3)" }}
            >
              <Search size={13} strokeWidth={1.5} />
              <span className="font-mono text-[11px] opacity-85">
                {isMac ? "⌘K" : "Ctrl+K"}
              </span>
            </button>

            <button
              onClick={() => {
                setShareMenuOpen(false);
                onToggleCmdJ();
              }}
              title={isMac ? "AI 学习指令 (⌘J)" : "AI 学习指令 (Ctrl+J)"}
              className="h-[26px] px-2 rounded-md flex items-center gap-1 text-[11.5px] transition-colors hover:bg-[var(--w-hover)] cursor-pointer"
              style={{
                color: cmdJOpen ? "var(--w-accent)" : "var(--w-text-3)",
                background: cmdJOpen ? "var(--w-accent-soft)" : undefined,
              }}
            >
              <Sparkles size={13} strokeWidth={1.5} />
              <span className="font-mono text-[11px] opacity-85">
                {isMac ? "⌘J" : "Ctrl+J"}
              </span>
            </button>

            {rightCollapsed && (
              <button
                onClick={onToggleRight}
                title={isMac ? "展开低语面板 (⌘])" : "展开低语面板 (Ctrl+])"}
                className="w-6 h-6 rounded-md flex items-center justify-center hover:bg-[var(--w-hover)] ml-0.5 cursor-pointer"
                style={{ color: "var(--w-text-3)" }}
              >
                <PanelRight size={14} strokeWidth={1.5} />
              </button>
            )}

            {/* Share Popover Menu */}
            {shareMenuOpen && (
              <div
                className="w-popover absolute right-0 top-[34px] z-30 w-[240px] rounded-[10px] p-1.5"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <div
                  className="px-2.5 py-1 text-[11px]"
                  style={{ color: "var(--w-text-3)" }}
                >
                  分享与导出
                </div>
                <div className="space-y-0.5 mt-0.5">
                  <button
                    onClick={() => {
                      setShareMenuOpen(false);
                      onExportMarkdown();
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-[7px] flex items-start gap-2.5 transition-colors hover:bg-[var(--w-hover)] cursor-pointer"
                  >
                    <FileText
                      size={14}
                      strokeWidth={1.5}
                      className="mt-0.5 shrink-0"
                      style={{ color: "var(--w-text-3)" }}
                    />
                    <div>
                      <div
                        className="text-[12.5px] font-medium"
                        style={{ color: "var(--w-text)" }}
                      >
                        导出整篇笔记 (.md)
                      </div>
                      <div
                        className="text-[11px]"
                        style={{ color: "var(--w-text-3)" }}
                      >
                        保存为标准 Markdown 文件
                      </div>
                    </div>
                  </button>
                  <button
                    onClick={() => {
                      setShareMenuOpen(false);
                      const view = viewRef.current;
                      let excerpt = "";
                      if (view) {
                        const sel = view.state.selection.main;
                        excerpt = !sel.empty
                          ? view.state.doc.sliceString(sel.from, sel.to).trim()
                          : getParagraphAroundPos(view.state, sel.head);
                      }
                      onOpenShareCard(excerpt);
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-[7px] flex items-start gap-2.5 transition-colors hover:bg-[var(--w-hover)] cursor-pointer"
                  >
                    <ImageIcon
                      size={14}
                      strokeWidth={1.5}
                      className="mt-0.5 shrink-0"
                      style={{ color: "var(--w-text-3)" }}
                    />
                    <div>
                      <div
                        className="text-[12.5px] font-medium"
                        style={{ color: "var(--w-text)" }}
                      >
                        生成概念分享图 (.png)
                      </div>
                      <div
                        className="text-[11px]"
                        style={{ color: "var(--w-text-3)" }}
                      >
                        截取选中片段或当前段落
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* Floating Cmd + J AI Learning Command Popover */}
            {cmdJOpen && (
              <div
                className="w-popover absolute right-0 top-[34px] z-30 w-[284px] rounded-[10px] p-1.5"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <div
                  className="px-2.5 py-1 flex items-center justify-between text-[11px]"
                  style={{ color: "var(--w-text-3)" }}
                >
                  <span>AI 学习指令</span>
                  <span className="font-mono">{isMac ? "⌘J" : "Ctrl+J"}</span>
                </div>
                <div className="space-y-0.5 mt-0.5">
                  <button
                    onClick={() => {
                      onCloseCmdJ();
                      onSelectAiAction("distill");
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-[7px] flex items-start gap-2.5 transition-colors hover:bg-[var(--w-hover)]"
                  >
                    <AlignLeft
                      size={14}
                      strokeWidth={1.5}
                      className="mt-0.5 shrink-0"
                      style={{ color: "var(--w-text-3)" }}
                    />
                    <div>
                      <div
                        className="text-[12.5px] font-medium"
                        style={{ color: "var(--w-text)" }}
                      >
                        提炼要点{" "}
                        <span
                          className="font-normal text-[11px]"
                          style={{ color: "var(--w-text-3)" }}
                        >
                          Distill
                        </span>
                      </div>
                      <div
                        className="text-[11px]"
                        style={{ color: "var(--w-text-3)" }}
                      >
                        提取 ≤3 条底层逻辑与前置盲区
                      </div>
                    </div>
                  </button>

                  <button
                    onClick={() => {
                      onCloseCmdJ();
                      onSelectAiAction("feynman");
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-[7px] flex items-start gap-2.5 transition-colors hover:bg-[var(--w-hover)]"
                  >
                    <PenLine
                      size={14}
                      strokeWidth={1.5}
                      className="mt-0.5 shrink-0"
                      style={{ color: "var(--w-accent)" }}
                    />
                    <div>
                      <div
                        className="text-[12.5px] font-medium"
                        style={{ color: "var(--w-text)" }}
                      >
                        费曼检验{" "}
                        <span
                          className="font-normal text-[11px]"
                          style={{ color: "var(--w-text-3)" }}
                        >
                          Feynman
                        </span>
                      </div>
                      <div
                        className="text-[11px]"
                        style={{ color: "var(--w-text-3)" }}
                      >
                        大白话复述，精准指出逻辑漏洞
                      </div>
                    </div>
                  </button>

                  <button
                    onClick={() => {
                      onCloseCmdJ();
                      onSelectAiAction("recall");
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-[7px] flex items-start gap-2.5 transition-colors hover:bg-[var(--w-hover)]"
                  >
                    <HelpCircle
                      size={14}
                      strokeWidth={1.5}
                      className="mt-0.5 shrink-0"
                      style={{ color: "var(--w-text-3)" }}
                    />
                    <div>
                      <div
                        className="text-[12.5px] font-medium"
                        style={{ color: "var(--w-text)" }}
                      >
                        场景出题{" "}
                        <span
                          className="font-normal text-[11px]"
                          style={{ color: "var(--w-text-3)" }}
                        >
                          Active Recall
                        </span>
                      </div>
                      <div
                        className="text-[11px]"
                        style={{ color: "var(--w-text-3)" }}
                      >
                        结合关联节点生成 2~3 道辨析题
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Centered Editorial Canvas with Generous Apple Whitespace */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto px-12 md:px-16 pt-7 pb-12"
          onClick={() => {
            if (cmdJOpen) onCloseCmdJ();
            if (shareMenuOpen) setShareMenuOpen(false);
          }}
        >
          {!note ? (
            <div
              className="h-full flex flex-col items-center justify-center gap-3 text-center select-none"
              style={{ color: "var(--w-text-3)" }}
            >
              <p className="text-[14px]">
                按下{" "}
                <span className="w-kbd">{isMac ? "⌘K" : "Ctrl+K"}</span>{" "}
                极速检索或直接以搜代建
              </p>
              <p className="text-[12px] opacity-75">
                或在左侧目录树中选择一篇笔记开始思考
              </p>
            </div>
          ) : (
            <div className="max-w-[660px] mx-auto h-full">
              <div ref={containerRef} className="min-h-[520px]" />
            </div>
          )}
        </div>
      </main>
    );
  }
);
