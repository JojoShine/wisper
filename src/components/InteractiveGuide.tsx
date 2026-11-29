import { ArrowRight, Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import { isMacPlatform } from "../api";

export interface GuideProgress {
  search: boolean;
  peek: boolean;
  whisper: boolean;
  mastery: boolean;
  review: boolean;
}

interface InteractiveGuideProps {
  open: boolean;
  step: number;
  progress: GuideProgress;
  onStepChange: (step: number) => void;
  onClose: () => void;
  onActionSearch: () => void;
  onActionPeek: () => void;
  onActionWhisper: () => void;
  onActionMastery: () => void;
  onActionReview: () => void;
}

export function InteractiveGuide({
  open,
  step,
  progress,
  onStepChange,
  onClose,
  onActionSearch,
  onActionPeek,
  onActionWhisper,
  onActionMastery,
  onActionReview,
}: InteractiveGuideProps) {
  if (!open) return null;

  const isMac = isMacPlatform();
  const mod = isMac ? "⌘" : "Ctrl+";
  const opt = isMac ? "⌥" : "Alt+";

  const steps = [
    {
      key: "search" as const,
      tag: "检索驱动 · 01",
      title: "以搜代建，消灭翻找摩擦",
      principle:
        "学习时想到任何概念先检索：命中直接打开或 ⇧↵ 追加速记，没命中直接回车建新节点，无需纠结放哪个目录。",
      task: `按下 ${mod}K 呼出混合检索（输入 ? 可切语义检索）`,
      actionLabel: `呼出 ${mod}K 试试`,
      onAction: onActionSearch,
    },
    {
      key: "peek" as const,
      tag: "心流不断 · 02",
      title: "就地透视，不跳页也能改笔记",
      principle:
        "读到陌生前置概念时，跳去另一页会打断思考。直接把双链在当前段落下方展开，看完或顺手改完按 Esc 即收。",
      task: `点击正文里的 [[双链]]，或在双链上按 ${opt}Space`,
      actionLabel: "演示就地透视",
      onAction: onActionPeek,
    },
    {
      key: "whisper" as const,
      tag: "静默联想 · 03",
      title: "让「低语」帮你记起学过的知识",
      principle:
        "最大的学习盲区是忘了以前记过相关概念。写作时右侧「低语」会静默推送最相关的 Top 3 片段，拖入正文即可建双链。",
      task: "查看右侧「低语」面板，点击片段透视或拖入编辑区",
      actionLabel: "定位到低语面板",
      onAction: onActionWhisper,
    },
    {
      key: "mastery" as const,
      tag: "显性盲区 · 04",
      title: "用 ○ / ◐ / ● 追踪真实掌握度",
      principle:
        "存下笔记不等于学会。用左侧目录树的圆点标记进度，每天在顶部一键筛选「○ 待掌握」集中攻克薄弱环节。",
      task: `按 ${mod}⇧S 或点击顶部状态徽章切换当前笔记掌握度`,
      actionLabel: "切换一次掌握度",
      onAction: onActionMastery,
    },
    {
      key: "review" as const,
      tag: "主动回忆 · 05",
      title: "提炼 · 费曼 · 出题完成内化闭环",
      principle:
        "合上原文用大白话复述，暴露隐含漏洞；把 AI 识别出的前置盲区一键转为 ○ 双链，再通过场景出题巩固记忆。",
      task: `按 ${mod}J 或切到右侧「复习」体验提炼、费曼与出题`,
      actionLabel: "打开复习面板",
      onAction: onActionReview,
    },
  ];

  const current = steps[Math.max(0, Math.min(step, steps.length - 1))];
  const isDone = progress[current.key];
  const isLast = step === steps.length - 1;

  return (
    <div
      className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 w-[420px] max-w-[92vw] select-none"
      style={{ pointerEvents: "auto" }}
    >
      <div className="w-popover rounded-[12px] p-4 space-y-3">
        {/* Top Row: Step Tag + Progress Dots + Close */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className="text-[11px] font-medium tracking-wide"
              style={{ color: "var(--w-text-3)" }}
            >
              {current.tag}
            </span>
            {isDone && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded-full text-[10.5px] font-medium"
                style={{
                  background: "color-mix(in srgb, var(--w-green) 14%, transparent)",
                  color: "var(--w-green)",
                }}
              >
                <Check size={10} strokeWidth={2.2} />
                已体验
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1">
              {steps.map((s, idx) => {
                const active = idx === step;
                const completed = progress[s.key];
                return (
                  <button
                    key={s.key}
                    onClick={() => onStepChange(idx)}
                    title={`第 ${idx + 1} 步：${s.title}`}
                    className="h-1.5 rounded-full transition-all cursor-pointer"
                    style={{
                      width: active ? 16 : 6,
                      background: active
                        ? "var(--w-text)"
                        : completed
                        ? "var(--w-green)"
                        : "var(--w-border-strong)",
                    }}
                  />
                );
              })}
            </div>
            <button
              onClick={onClose}
              title="关闭指南"
              className="w-5 h-5 rounded flex items-center justify-center hover:bg-[var(--w-hover)] cursor-pointer"
              style={{ color: "var(--w-text-3)" }}
            >
              <X size={13} strokeWidth={1.6} />
            </button>
          </div>
        </div>

        {/* Title & Learning Principle */}
        <div className="space-y-1">
          <h3
            className="text-[14px] font-semibold tracking-tight"
            style={{ color: "var(--w-text)" }}
          >
            {current.title}
          </h3>
          <p
            className="text-[12px] leading-[1.65]"
            style={{ color: "var(--w-text-3)" }}
          >
            {current.principle}
          </p>
        </div>

        {/* Hands-on Task Box */}
        <div
          className="px-3 py-2 rounded-[8px] w-hairline flex items-center justify-between gap-3"
          style={{ background: "var(--w-surface)" }}
        >
          <span
            className="text-[11.5px] leading-snug"
            style={{ color: "var(--w-text-2)" }}
          >
            {current.task}
          </span>
          <button
            onClick={current.onAction}
            className="shrink-0 px-2.5 py-1 rounded-[6px] text-[11.5px] font-medium inline-flex items-center gap-1 transition-opacity hover:opacity-85 cursor-pointer"
            style={{
              background: "var(--w-accent)",
              color: "var(--w-accent-fg)",
            }}
          >
            <span>{current.actionLabel}</span>
            <ArrowRight size={11} strokeWidth={1.8} />
          </button>
        </div>

        {/* Footer Prev / Next */}
        <div className="flex items-center justify-between pt-0.5 text-[11.5px]">
          <button
            onClick={() => onStepChange(Math.max(0, step - 1))}
            disabled={step === 0}
            className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-md hover:bg-[var(--w-hover)] disabled:opacity-30 cursor-pointer"
            style={{ color: "var(--w-text-3)" }}
          >
            <ChevronLeft size={13} strokeWidth={1.6} />
            <span>上一步</span>
          </button>

          <span style={{ color: "var(--w-text-4)" }}>
            {step + 1} / {steps.length}
          </span>

          {isLast ? (
            <button
              onClick={onClose}
              className="px-2.5 py-1 rounded-[6px] font-medium hover:bg-[var(--w-hover)] cursor-pointer"
              style={{ color: "var(--w-text)" }}
            >
              开始使用
            </button>
          ) : (
            <button
              onClick={() => onStepChange(step + 1)}
              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md font-medium hover:bg-[var(--w-hover)] cursor-pointer"
              style={{ color: "var(--w-text)" }}
            >
              <span>下一步</span>
              <ChevronRight size={13} strokeWidth={1.6} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
