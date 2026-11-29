import { useMemo, useState } from "react";
import { Loader2, PanelRight, Plus, RefreshCw } from "lucide-react";
import type {
  AiDistillResult,
  AiFeynmanResult,
  AiRecallResult,
  AiSubMode,
  MasteryStatus,
  NoteDocument,
  RightPanelTab,
  WhisperItem,
} from "../types";
import { isMacPlatform } from "../api";
import { MasteryIcon, masteryLabel } from "./MasteryIcon";

interface SidebarRightProps {
  width: number;
  activeTab: RightPanelTab;
  aiMode: AiSubMode;
  onTabChange: (tab: RightPanelTab) => void;
  onAiModeChange: (mode: AiSubMode) => void;
  onCollapse: () => void;
  currentNote: NoteDocument | null;
  whisperItems: WhisperItem[];
  whisperLoading: boolean;
  onPeekWhisperItem: (item: WhisperItem) => void;
  onJumpToHeading: (lineNumber: number) => void;
  // AI learning loop
  aiLoading: boolean;
  aiError: string | null;
  distillResult: AiDistillResult | null;
  feynmanResult: AiFeynmanResult | null;
  recallResult: AiRecallResult | null;
  onRunDistill: () => void;
  onRunFeynman: (explanation: string) => void;
  onRunRecall: () => void;
  onCreateBlindspotLink: (concept: string) => void;
  createdBlindspots: Record<string, boolean>;
  onUpdateCurrentMastery: (status: MasteryStatus) => void;
  onOpenSettings: () => void;
}

interface HeadingItem {
  level: number;
  text: string;
  line: number;
}

export function SidebarRight({
  width,
  activeTab,
  aiMode,
  onTabChange,
  onAiModeChange,
  onCollapse,
  currentNote,
  whisperItems,
  whisperLoading,
  onPeekWhisperItem,
  onJumpToHeading,
  aiLoading,
  aiError,
  distillResult,
  feynmanResult,
  recallResult,
  onRunDistill,
  onRunFeynman,
  onRunRecall,
  onCreateBlindspotLink,
  createdBlindspots,
  onUpdateCurrentMastery,
  onOpenSettings,
}: SidebarRightProps) {
  const [feynmanInput, setFeynmanInput] = useState("");
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const isMac = isMacPlatform();

  const headings = useMemo<HeadingItem[]>(() => {
    if (!currentNote) return [];
    const lines = currentNote.body.split("\n");
    const out: HeadingItem[] = [];
    let inCode = false;
    lines.forEach((raw, idx) => {
      const trimmed = raw.trim();
      if (trimmed.startsWith("```")) {
        inCode = !inCode;
        return;
      }
      if (inCode) return;
      const m = /^(#{1,3})\s+(.+)$/.exec(trimmed);
      if (m) {
        out.push({ level: m[1].length, text: m[2].trim(), line: idx + 1 });
      }
    });
    return out;
  }, [currentNote]);

  const handleSelectOption = (qIdx: number, optIdx: number, correctIdx: number) => {
    setSelectedAnswers((prev) => ({ ...prev, [qIdx]: optIdx }));
    if (optIdx !== correctIdx && currentNote && currentNote.status === "mastered") {
      // PRD 4.2: 答错的知识点自动提示降级为 ◐ 模糊
    }
  };

  return (
    <aside
      style={{ width }}
      className="w-right shrink-0 flex flex-col select-none h-full"
    >
      {/* Top Segmented Control */}
      <div
        data-tauri-drag-region
        className="h-[44px] px-3 flex items-center justify-between gap-2 shrink-0"
      >
        <div className="w-seg-track grid grid-cols-3 gap-0.5 p-[2px] rounded-[7px] text-[11.5px] flex-1">
          {(
            [
              { id: "whisper", label: "低语" },
              { id: "outline", label: "大纲" },
              { id: "review", label: "复习" },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onTabChange(tab.id)}
                className={`w-seg-btn py-[3.5px] rounded-[5px] ${
                  active ? "active" : ""
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <button
          onClick={onCollapse}
          title={isMac ? "折叠右侧栏 (⌘])" : "折叠右侧栏 (Ctrl+])"}
          className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 transition-colors hover:bg-[var(--w-hover)]"
          style={{ color: "var(--w-text-3)" }}
        >
          <PanelRight size={14} strokeWidth={1.5} />
        </button>
      </div>

      {/* TAB 1: WHISPER PANEL (Airy, borderless quiet snippets) */}
      {activeTab === "whisper" && (
        <div className="flex-1 overflow-y-auto px-3 pt-2 pb-6">
          <div
            className="px-2 pb-3 flex items-center justify-between text-[11px]"
            style={{ color: "var(--w-text-3)" }}
          >
            <span>静默联想 · Top 3</span>
            {whisperLoading ? (
              <Loader2 size={11} className="animate-spin opacity-60" />
            ) : (
              <span
                className="w-1.5 h-1.5 rounded-full opacity-60"
                style={{ background: "var(--w-accent)" }}
                title="写作时后台实时联想"
              />
            )}
          </div>

          {whisperItems.length === 0 ? (
            <div
              className="px-2.5 py-6 text-[12px] leading-[1.65]"
              style={{ color: "var(--w-text-3)" }}
            >
              继续阅读或撰写当前段落，低语面板会静默浮现库中语义最相关的历史片段。
            </div>
          ) : (
            <div className="space-y-1">
              {whisperItems.map((item, idx) => (
                <div key={`${item.notePath}-${item.chunkIndex}`}>
                  {idx > 0 && <div className="mx-2.5 w-hairline-b my-1" />}
                  <div
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("application/x-wisper-link", item.title);
                      e.dataTransfer.setData("text/plain", `[[${item.title}]]`);
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => onPeekWhisperItem(item)}
                    className="w-whisper-item px-2.5 py-3 cursor-pointer"
                    title="点击就地透视 · 拖入编辑区自动生成双链"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div
                        className="flex items-center gap-1.5 text-[12.5px] font-medium truncate"
                        style={{ color: "var(--w-text)" }}
                      >
                        <MasteryIcon status={item.status} size={9.5} />
                        <span className="truncate">{item.title}</span>
                      </div>
                      <span
                        className="w-drag-hint text-[10.5px] shrink-0"
                        style={{ color: "var(--w-accent)" }}
                      >
                        拖入建链
                      </span>
                    </div>
                    <p
                      className="text-[12px] leading-[1.65] line-clamp-3"
                      style={{ color: "var(--w-text-3)" }}
                    >
                      {item.excerpt}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: OUTLINE */}
      {activeTab === "outline" && (
        <div className="flex-1 overflow-y-auto px-4 pt-2 pb-6">
          <div className="text-[11px] pb-3" style={{ color: "var(--w-text-3)" }}>
            文档大纲
          </div>
          {headings.length === 0 ? (
            <div className="text-[12px]" style={{ color: "var(--w-text-3)" }}>
              当前笔记暂无 Markdown 标题（# / ## / ###）。
            </div>
          ) : (
            <div className="space-y-1.5 text-[12.5px]">
              {headings.map((h, i) => (
                <button
                  key={`${h.line}-${i}`}
                  onClick={() => onJumpToHeading(h.line)}
                  className="w-full text-left py-1 rounded-md px-1.5 transition-colors hover:bg-[var(--w-hover)] truncate"
                  style={{
                    paddingLeft: (h.level - 1) * 12 + 6,
                    color: h.level === 1 ? "var(--w-text)" : "var(--w-text-3)",
                    fontWeight: h.level === 1 ? 500 : 400,
                  }}
                >
                  {h.text}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: AI REVIEW DRAWER (Ultra-minimal Apple HIG) */}
      {activeTab === "review" && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Lightweight Mode Pill Strip (no heavy underline tab bar) */}
          <div className="px-3.5 pt-1 pb-2 flex items-center gap-1 text-[11.5px] shrink-0">
            {(
              [
                { id: "distill", label: "提炼" },
                { id: "feynman", label: "费曼" },
                { id: "recall", label: "出题" },
              ] as const
            ).map((m) => {
              const active = aiMode === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => onAiModeChange(m.id)}
                  className="px-2.5 py-1 rounded-[6px] transition-colors cursor-pointer"
                  style={{
                    background: active ? "var(--w-active)" : "transparent",
                    color: active ? "var(--w-text)" : "var(--w-text-3)",
                    fontWeight: active ? 500 : 400,
                  }}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto px-3.5 pt-1 pb-5 space-y-3.5 text-[12.5px]">
            {aiError && (
              <div
                className="p-2.5 rounded-[8px] text-[11.5px] leading-relaxed w-hairline space-y-1.5"
                style={{ background: "var(--w-card)", color: "var(--w-amber)" }}
              >
                <div>{aiError}</div>
                <button
                  onClick={onOpenSettings}
                  className="font-medium hover:underline cursor-pointer"
                  style={{ color: "var(--w-text)" }}
                >
                  前往设置配置模型 →
                </button>
              </div>
            )}

            {/* DISTILL MODE */}
            {aiMode === "distill" && (
              <div className="space-y-3">
                <button
                  onClick={onRunDistill}
                  disabled={aiLoading || !currentNote}
                  className="w-full py-2 px-3 rounded-[8px] text-[12px] font-medium flex items-center justify-center gap-1.5 w-hairline transition-colors hover:bg-[var(--w-hover)] disabled:opacity-45 cursor-pointer"
                  style={{
                    background: "var(--w-card)",
                    color: "var(--w-text)",
                  }}
                >
                  {aiLoading ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <RefreshCw size={12} strokeWidth={1.6} />
                  )}
                  <span>
                    {distillResult ? "重新提炼要点" : "提炼 ≤3 条底层逻辑"}
                  </span>
                </button>

                {distillResult && (
                  <>
                    <div className="space-y-2">
                      {distillResult.points.map((pt, i) => (
                        <div
                          key={i}
                          className="p-2.5 rounded-[8px] w-hairline leading-[1.65]"
                          style={{
                            background: "var(--w-card)",
                            color: "var(--w-text-2)",
                          }}
                        >
                          {pt}
                        </div>
                      ))}
                    </div>

                    {distillResult.prerequisites.length > 0 && (
                      <div className="pt-2 w-hairline-t space-y-1.5">
                        <div
                          className="text-[11px]"
                          style={{ color: "var(--w-text-3)" }}
                        >
                          前置盲区
                        </div>
                        {distillResult.prerequisites.map((pre) => {
                          const done = !!createdBlindspots[pre];
                          return (
                            <div
                              key={pre}
                              className="flex items-center justify-between gap-2 py-0.5"
                            >
                              <span
                                className="truncate"
                                style={{ color: "var(--w-text)" }}
                              >
                                {pre}
                              </span>
                              <button
                                onClick={() => onCreateBlindspotLink(pre)}
                                disabled={done}
                                className="shrink-0 px-2 py-0.5 rounded-[5px] text-[11px] font-medium inline-flex items-center gap-0.5 cursor-pointer"
                                style={{
                                  background: "var(--w-accent-soft)",
                                  color: "var(--w-accent)",
                                }}
                              >
                                {done ? (
                                  "✓ 已建"
                                ) : (
                                  <>
                                    <Plus size={10} /> ○ 双链
                                  </>
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* FEYNMAN CHECK MODE (Single clean integrated composer) */}
            {aiMode === "feynman" && (
              <div className="space-y-3.5">
                <div
                  className="rounded-[9px] w-hairline overflow-hidden"
                  style={{ background: "var(--w-card)" }}
                >
                  <textarea
                    rows={4}
                    value={feynmanInput}
                    onChange={(e) => setFeynmanInput(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                        e.preventDefault();
                        if (feynmanInput.trim() && currentNote && !aiLoading) {
                          onRunFeynman(feynmanInput);
                        }
                      }
                    }}
                    placeholder="合上原文，用大白话复述核心机制…"
                    className="w-full px-3 pt-2.5 pb-1 bg-transparent text-[12.5px] leading-[1.65] outline-none resize-none select-text"
                    style={{ color: "var(--w-text)" }}
                  />
                  <div className="px-2.5 py-2 flex items-center justify-between">
                    <span
                      className="text-[10.5px] font-mono"
                      style={{ color: "var(--w-text-4)" }}
                    >
                      {isMac ? "⌘↵" : "Ctrl+↵"}
                    </span>
                    <button
                      onClick={() => onRunFeynman(feynmanInput)}
                      disabled={aiLoading || !feynmanInput.trim() || !currentNote}
                      className="px-2.5 py-1 rounded-[6px] text-[11.5px] font-medium inline-flex items-center gap-1 transition-opacity disabled:opacity-35 cursor-pointer"
                      style={{
                        background: "var(--w-accent)",
                        color: "var(--w-accent-fg)",
                      }}
                    >
                      {aiLoading && <Loader2 size={11} className="animate-spin" />}
                      <span>检验</span>
                    </button>
                  </div>
                </div>

                {feynmanResult && (
                  <div className="space-y-3 pt-1">
                    <div className="space-y-1">
                      <div
                        className="text-[11.5px] font-medium"
                        style={{ color: "var(--w-green)" }}
                      >
                        ✓ 已掌握
                      </div>
                      <p
                        className="leading-[1.65]"
                        style={{ color: "var(--w-text-2)" }}
                      >
                        {feynmanResult.strengths}
                      </p>
                    </div>

                    <div className="space-y-1 pt-2 w-hairline-t">
                      <div
                        className="text-[11.5px] font-medium"
                        style={{ color: "var(--w-amber)" }}
                      >
                        △ 逻辑缺口
                      </div>
                      <p
                        className="leading-[1.65]"
                        style={{ color: "var(--w-text-2)" }}
                      >
                        {feynmanResult.gaps}
                      </p>
                    </div>

                    {feynmanResult.prerequisites.length > 0 && (
                      <div className="pt-2 w-hairline-t space-y-1.5">
                        <div
                          className="text-[11px]"
                          style={{ color: "var(--w-text-3)" }}
                        >
                          前置盲区
                        </div>
                        {feynmanResult.prerequisites.map((pre) => {
                          const done = !!createdBlindspots[pre];
                          return (
                            <div
                              key={pre}
                              className="flex items-center justify-between gap-2"
                            >
                              <span
                                className="truncate"
                                style={{ color: "var(--w-text)" }}
                              >
                                {pre}
                              </span>
                              <button
                                onClick={() => onCreateBlindspotLink(pre)}
                                disabled={done}
                                className="shrink-0 px-2 py-0.5 rounded-[5px] text-[11px] font-medium cursor-pointer"
                                style={{
                                  background: "var(--w-accent-soft)",
                                  color: "var(--w-accent)",
                                }}
                              >
                                {done ? "✓ 已建" : "+ ○ 双链"}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="pt-2 w-hairline-t flex items-center justify-between text-[11.5px]">
                      <span style={{ color: "var(--w-text-3)" }}>
                        建议：{masteryLabel(feynmanResult.suggestedStatus)}
                      </span>
                      <button
                        onClick={() =>
                          onUpdateCurrentMastery(feynmanResult.suggestedStatus)
                        }
                        className="font-medium hover:underline cursor-pointer"
                        style={{ color: "var(--w-accent)" }}
                      >
                        应用状态
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ACTIVE RECALL MODE */}
            {aiMode === "recall" && (
              <div className="space-y-3">
                <button
                  onClick={() => {
                    setSelectedAnswers({});
                    onRunRecall();
                  }}
                  disabled={aiLoading || !currentNote}
                  className="w-full py-2 px-3 rounded-[8px] text-[12px] font-medium flex items-center justify-center gap-1.5 w-hairline transition-colors hover:bg-[var(--w-hover)] disabled:opacity-45 cursor-pointer"
                  style={{
                    background: "var(--w-card)",
                    color: "var(--w-text)",
                  }}
                >
                  {aiLoading ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <RefreshCw size={12} strokeWidth={1.6} />
                  )}
                  <span>{recallResult ? "换一批辨析题" : "生成 2 道场景辨析题"}</span>
                </button>

                {recallResult?.questions.map((q, qIdx) => {
                  const picked = selectedAnswers[qIdx];
                  const answered = picked !== undefined;
                  const isCorrect = picked === q.correctIndex;
                  return (
                    <div
                      key={qIdx}
                      className="p-3 rounded-[9px] w-hairline space-y-2.5"
                      style={{ background: "var(--w-card)" }}
                    >
                      <div
                        className="flex items-center justify-between text-[11px]"
                        style={{ color: "var(--w-text-3)" }}
                      >
                        <span>辨析 {qIdx + 1}</span>
                        <span className="truncate max-w-[130px]">{q.relatedNote}</span>
                      </div>
                      <p
                        className="font-medium leading-[1.6]"
                        style={{ color: "var(--w-text)" }}
                      >
                        {q.question}
                      </p>
                      <div className="space-y-1.5 text-[12px]">
                        {q.options.map((opt, oIdx) => {
                          const letter = String.fromCharCode(65 + oIdx);
                          const isPicked = picked === oIdx;
                          const showRight = answered && oIdx === q.correctIndex;
                          const showWrong = answered && isPicked && !isCorrect;
                          return (
                            <button
                              key={oIdx}
                              onClick={() =>
                                handleSelectOption(qIdx, oIdx, q.correctIndex)
                              }
                              className="w-full text-left px-2.5 py-1.5 rounded-[7px] transition-colors w-hairline cursor-pointer"
                              style={{
                                background: showRight
                                  ? "var(--w-accent-soft)"
                                  : showWrong
                                  ? "color-mix(in srgb, var(--w-amber) 12%, transparent)"
                                  : "transparent",
                                borderColor: showRight
                                  ? "var(--w-accent-border)"
                                  : undefined,
                                color: showRight
                                  ? "var(--w-accent)"
                                  : showWrong
                                  ? "var(--w-amber)"
                                  : "var(--w-text-2)",
                                fontWeight: showRight || isPicked ? 500 : 400,
                              }}
                            >
                              {letter}. {opt}
                            </button>
                          );
                        })}
                      </div>

                      {answered && (
                        <div className="pt-2 w-hairline-t space-y-1.5 text-[12px]">
                          <div
                            className="font-medium"
                            style={{
                              color: isCorrect ? "var(--w-green)" : "var(--w-amber)",
                            }}
                          >
                            {isCorrect ? "✓ 回答正确" : "△ 存在偏差"}
                          </div>
                          <p
                            className="leading-[1.6]"
                            style={{ color: "var(--w-text-3)" }}
                          >
                            {q.explanation}
                          </p>
                          {!isCorrect && (
                            <button
                              onClick={() => onUpdateCurrentMastery("learning")}
                              className="text-[11.5px] font-medium hover:underline cursor-pointer"
                              style={{ color: "var(--w-accent)" }}
                            >
                              降级为 ◐ 学习中 →
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
