import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Search } from "lucide-react";
import type { SearchResult } from "../types";
import { isMacPlatform, searchNotes } from "../api";
import { MasteryIcon } from "./MasteryIcon";

interface SearchModalProps {
  open: boolean;
  onClose: () => void;
  onOpenNote: (path: string) => void;
  onCreateNote: (title: string) => void;
  onQuickAppend: (path: string, snippet: string) => Promise<void>;
  onPeekResult: (title: string) => void;
}

export function SearchModal({
  open,
  onClose,
  onOpenNote,
  onCreateNote,
  onQuickAppend,
  onPeekResult,
}: SearchModalProps) {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"exact" | "semantic">("exact");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [appendTarget, setAppendTarget] = useState<SearchResult | null>(null);
  const [appendText, setAppendText] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const appendInputRef = useRef<HTMLInputElement | null>(null);
  const isMac = isMacPlatform();

  // Effective mode automatically switches to semantic when prefixed with `?`
  const effectiveMode: "exact" | "semantic" =
    query.trim().startsWith("?") || query.trim().startsWith("？")
      ? "semantic"
      : mode;

  const cleanTitleQuery = query.trim().replace(/^[?？]\s*/, "");

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setMode("exact");
    setSelectedIdx(0);
    setAppendTarget(null);
    setAppendText("");
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const delay = effectiveMode === "semantic" ? 180 : 25;

    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await searchNotes(query, effectiveMode);
        if (!cancelled) {
          setResults(res);
          setSelectedIdx(0);
        }
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, delay);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, effectiveMode]);

  useEffect(() => {
    if (appendTarget) {
      requestAnimationFrame(() => appendInputRef.current?.focus());
    }
  }, [appendTarget]);

  if (!open) return null;

  const hasCreateOption =
    cleanTitleQuery.length > 0 &&
    !results.some(
      (r) => r.title.toLowerCase() === cleanTitleQuery.toLowerCase()
    );
  const totalItems = results.length + (hasCreateOption ? 1 : 0);

  const handleKeyDown = async (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (appendTarget) {
        setAppendTarget(null);
        requestAnimationFrame(() => inputRef.current?.focus());
      } else {
        onClose();
      }
      return;
    }

    if (appendTarget) return;

    if (e.key === "Tab") {
      e.preventDefault();
      setMode((prev) => (prev === "exact" ? "semantic" : "exact"));
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (totalItems > 0) setSelectedIdx((i) => (i + 1) % totalItems);
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (totalItems > 0)
        setSelectedIdx((i) => (i - 1 + totalItems) % totalItems);
      return;
    }

    if (e.altKey && e.code === "Space") {
      e.preventDefault();
      const hit = results[selectedIdx];
      if (hit) {
        onClose();
        onPeekResult(hit.title);
      }
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      const hit = results[selectedIdx];
      if (hit) {
        if (e.shiftKey) {
          setAppendTarget(hit);
          setAppendText("");
        } else {
          onOpenNote(hit.notePath);
          onClose();
        }
      } else if (hasCreateOption) {
        onCreateNote(cleanTitleQuery);
        onClose();
      }
    }
  };

  const handleSubmitAppend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appendTarget || !appendText.trim()) return;
    await onQuickAppend(appendTarget.notePath, appendText.trim());
    setAppendTarget(null);
    setAppendText("");
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[13vh] select-none"
      style={{
        background: "var(--w-backdrop)",
        backdropFilter: "blur(2px)",
        WebkitBackdropFilter: "blur(2px)",
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-popover w-[544px] max-w-[92vw] rounded-[12px] overflow-hidden"
        onKeyDown={handleKeyDown}
      >
        {/* Top Search Input */}
        <div className="h-[48px] px-4 flex items-center gap-2.5 w-hairline-b">
          {loading ? (
            <Loader2
              size={15}
              className="animate-spin shrink-0"
              style={{ color: "var(--w-text-3)" }}
            />
          ) : (
            <Search
              size={15}
              strokeWidth={1.6}
              className="shrink-0"
              style={{ color: "var(--w-text-3)" }}
            />
          )}

          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="检索笔记标题与内容，或输入 ? 开启语义检索…"
            className="flex-1 bg-transparent outline-none text-[14px] select-text"
            style={{ color: "var(--w-text)" }}
          />

          <div className="w-seg-track inline-flex p-[2px] rounded-[6px] text-[11px] shrink-0">
            <button
              type="button"
              onClick={() => setMode("exact")}
              className={`w-seg-btn px-2 py-[2px] rounded-[4px] ${
                effectiveMode === "exact" ? "active" : ""
              }`}
            >
              精确
            </button>
            <button
              type="button"
              onClick={() => setMode("semantic")}
              className="px-2 py-[2px] rounded-[4px] transition-all"
              style={{
                background:
                  effectiveMode === "semantic"
                    ? "var(--w-accent)"
                    : "transparent",
                color:
                  effectiveMode === "semantic"
                    ? "var(--w-accent-fg)"
                    : "var(--w-text-3)",
                fontWeight: effectiveMode === "semantic" ? 500 : 400,
              }}
            >
              语义
            </button>
          </div>
        </div>

        {/* Inline Shift+Enter Quick Append Bar */}
        {appendTarget ? (
          <form onSubmit={handleSubmitAppend} className="p-4 space-y-3">
            <div className="flex items-center justify-between text-[12px]">
              <span style={{ color: "var(--w-text-3)" }}>
                向{" "}
                <span className="font-medium" style={{ color: "var(--w-text)" }}>
                  {appendTarget.title}
                </span>{" "}
                末尾追加一条速记
              </span>
              <button
                type="button"
                onClick={() => setAppendTarget(null)}
                className="w-kbd cursor-pointer"
              >
                Esc 返回
              </button>
            </div>
            <input
              ref={appendInputRef}
              value={appendText}
              onChange={(e) => setAppendText(e.target.value)}
              placeholder="输入速记内容，回车直接写入并自动保存…"
              className="w-full h-9 px-3 rounded-[8px] text-[13px] outline-none w-hairline select-text"
              style={{ background: "var(--w-card)", color: "var(--w-text)" }}
            />
          </form>
        ) : (
          /* Results List */
          <div className="max-h-[360px] overflow-y-auto p-1.5 space-y-0.5">
            {results.map((item, idx) => {
              const active = idx === selectedIdx;
              const pct =
                item.matchType === "semantic"
                  ? `${Math.min(99, Math.max(40, Math.round(item.score * 100)))}%`
                  : null;
              return (
                <div
                  key={`${item.notePath}-${item.chunkIndex}`}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => {
                    onOpenNote(item.notePath);
                    onClose();
                  }}
                  className="px-3 py-2.5 rounded-[8px] cursor-pointer transition-colors"
                  style={{
                    background: active ? "var(--w-active)" : "transparent",
                  }}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div
                      className="flex items-center gap-2 text-[13px] font-medium truncate"
                      style={{ color: "var(--w-text)" }}
                    >
                      <MasteryIcon status={item.status} size={10} />
                      <span className="truncate">{item.title}</span>
                    </div>
                    <div
                      className="flex items-center gap-2 text-[11px] shrink-0"
                      style={{ color: "var(--w-text-3)" }}
                    >
                      {item.folder && <span>{item.folder}</span>}
                      {pct && (
                        <span
                          className="px-1.5 py-[1px] rounded text-[10.5px]"
                          style={{
                            background: "var(--w-accent-soft)",
                            color: "var(--w-accent)",
                          }}
                        >
                          段落 {pct}
                        </span>
                      )}
                    </div>
                  </div>
                  {item.snippet && (
                    <p
                      className="mt-1 pl-[18px] text-[12px] truncate"
                      style={{ color: "var(--w-text-3)" }}
                    >
                      {item.snippet}
                    </p>
                  )}
                </div>
              );
            })}

            {results.length === 0 && !hasCreateOption && (
              <div
                className="py-8 text-center text-[12.5px]"
                style={{ color: "var(--w-text-3)" }}
              >
                没有匹配的笔记
              </div>
            )}

            {hasCreateOption && (
              <>
                {results.length > 0 && <div className="my-1 mx-2 w-hairline-b" />}
                <div
                  onMouseEnter={() => setSelectedIdx(results.length)}
                  onClick={() => {
                    onCreateNote(cleanTitleQuery);
                    onClose();
                  }}
                  className="px-3 py-2 rounded-[8px] flex items-center gap-2 text-[12.5px] cursor-pointer transition-colors"
                  style={{
                    background:
                      selectedIdx === results.length
                        ? "var(--w-active)"
                        : "transparent",
                    color: "var(--w-text-2)",
                  }}
                >
                  <Plus
                    size={13.5}
                    strokeWidth={1.6}
                    style={{ color: "var(--w-accent)" }}
                  />
                  <span className="truncate">
                    以「{cleanTitleQuery}」新建{" "}
                    <span style={{ color: "var(--w-text-3)" }}>○ 待掌握</span>{" "}
                    笔记
                  </span>
                </div>
              </>
            )}
          </div>
        )}

        {/* Compact Apple Keycap Footer */}
        <div
          className="h-[34px] px-4 w-hairline-t flex items-center justify-between text-[11px]"
          style={{ color: "var(--w-text-3)" }}
        >
          <div className="flex items-center gap-3.5">
            <span className="flex items-center gap-1">
              <span className="w-kbd">↵</span>打开 / 新建
            </span>
            <span className="flex items-center gap-1">
              <span className="w-kbd">⇧↵</span>追加速记
            </span>
            <span className="flex items-center gap-1">
              <span className="w-kbd">{isMac ? "⌥Space" : "Alt+Space"}</span>
              就地透视
            </span>
          </div>
          <span className="flex items-center gap-1">
            <span className="w-kbd">Tab</span>切换模式
          </span>
        </div>
      </div>
    </div>
  );
}
