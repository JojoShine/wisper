import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, X } from "lucide-react";
import { saveExportDialog, writeExportFile } from "../api";

interface ShareCardModalProps {
  open: boolean;
  noteTitle: string;
  noteFolder: string;
  initialExcerpt: string;
  onClose: () => void;
}

type CardStyle = "dark" | "light" | "silver";

const CARD_PALETTES: Record<
  CardStyle,
  {
    outerBg: string;
    cardBg: string;
    cardBorder: string;
    title: string;
    body: string;
    muted: string;
    divider: string;
    badgeBg: string;
  }
> = {
  dark: {
    outerBg: "#0D0D0F",
    cardBg: "#17171B",
    cardBorder: "rgba(255,255,255,0.10)",
    title: "#F5F5F7",
    body: "#D6D6DC",
    muted: "#8E8E93",
    divider: "rgba(255,255,255,0.08)",
    badgeBg: "rgba(255,255,255,0.08)",
  },
  light: {
    outerBg: "#EFEFF3",
    cardBg: "#FFFFFF",
    cardBorder: "rgba(0,0,0,0.08)",
    title: "#141416",
    body: "#3A3A3E",
    muted: "#86868B",
    divider: "rgba(0,0,0,0.07)",
    badgeBg: "rgba(0,0,0,0.05)",
  },
  silver: {
    outerBg: "#DFE2E8",
    cardBg: "#F7F7FA",
    cardBorder: "rgba(0,0,0,0.08)",
    title: "#18181B",
    body: "#3F3F46",
    muted: "#71717A",
    divider: "rgba(0,0,0,0.07)",
    badgeBg: "rgba(0,0,0,0.055)",
  },
};

function cleanMarkdownForCard(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/==(.+?)==/g, "$1")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split("\n");
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const ch of para) {
      const test = current + ch;
      if (ctx.measureText(test).width > maxWidth && current.length > 0) {
        lines.push(current);
        current = ch;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function renderShareCard(
  canvas: HTMLCanvasElement,
  title: string,
  folder: string,
  text: string,
  style: CardStyle
) {
  const palette = CARD_PALETTES[style];
  const dpr = 2;
  const width = 640;
  const outerPad = 36;
  const cardPadX = 40;
  const cardPadTop = 38;
  const cardPadBottom = 30;
  const contentWidth = width - outerPad * 2 - cardPadX * 2;
  const fontFamily =
    '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", sans-serif';

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Measure lines first to compute exact dynamic card height
  ctx.font = `600 22px ${fontFamily}`;
  const titleLines = wrapLines(ctx, title || "Wisper 笔记片段", contentWidth);

  ctx.font = `400 16px ${fontFamily}`;
  const cleaned = cleanMarkdownForCard(text || "暂无内容");
  const bodyLines = wrapLines(ctx, cleaned, contentWidth).slice(0, 32);

  const metaHeight = folder ? 28 : 0;
  const titleHeight = titleLines.length * 32;
  const bodyHeight = Math.max(60, bodyLines.length * 29);
  const footerHeight = 46;
  const cardHeight =
    cardPadTop + metaHeight + titleHeight + 18 + bodyHeight + 26 + footerHeight + cardPadBottom;
  const totalHeight = cardHeight + outerPad * 2;

  canvas.width = width * dpr;
  canvas.height = totalHeight * dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${totalHeight}px`;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Outer canvas background
  ctx.fillStyle = palette.outerBg;
  ctx.fillRect(0, 0, width, totalHeight);

  // Inner Apple card
  const cx = outerPad;
  const cy = outerPad;
  const cw = width - outerPad * 2;
  drawRoundedRect(ctx, cx, cy, cw, cardHeight, 18);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = palette.cardBorder;
  ctx.stroke();

  let cursorY = cy + cardPadTop;
  const textX = cx + cardPadX;

  // Folder eyebrow
  if (folder) {
    ctx.font = `500 12px ${fontFamily}`;
    ctx.fillStyle = palette.muted;
    ctx.fillText(folder, textX, cursorY + 11);
    cursorY += metaHeight;
  }

  // Title
  ctx.font = `600 22px ${fontFamily}`;
  ctx.fillStyle = palette.title;
  for (const line of titleLines) {
    ctx.fillText(line, textX, cursorY + 21);
    cursorY += 32;
  }

  cursorY += 18;

  // Body lines
  ctx.font = `400 16px ${fontFamily}`;
  ctx.fillStyle = palette.body;
  for (const line of bodyLines) {
    if (line) {
      ctx.fillText(line, textX, cursorY + 18);
    }
    cursorY += 29;
  }

  // Divider
  cursorY += 22;
  ctx.beginPath();
  ctx.moveTo(textX, cursorY);
  ctx.lineTo(textX + contentWidth, cursorY);
  ctx.strokeStyle = palette.divider;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Footer Brand
  const footY = cursorY + 30;
  ctx.font = `600 13px ${fontFamily}`;
  ctx.fillStyle = palette.title;
  ctx.fillText("Wisper", textX, footY);

  ctx.font = `400 12px ${fontFamily}`;
  ctx.fillStyle = palette.muted;
  const tagline = "Retrieval-First Knowledge Note";
  const tagWidth = ctx.measureText(tagline).width;
  ctx.fillText(tagline, textX + contentWidth - tagWidth, footY);
}

export function ShareCardModal({
  open,
  noteTitle,
  noteFolder,
  initialExcerpt,
  onClose,
}: ShareCardModalProps) {
  const [excerpt, setExcerpt] = useState(initialExcerpt);
  const [cardStyle, setCardStyle] = useState<CardStyle>("dark");
  const [copied, setCopied] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setExcerpt(initialExcerpt);
    setCopied(false);
    setSavedMsg(null);
    const currentTheme =
      document.documentElement.getAttribute("data-theme") === "dark"
        ? "dark"
        : "light";
    setCardStyle(currentTheme);
  }, [open, initialExcerpt]);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    renderShareCard(canvasRef.current, noteTitle, noteFolder, excerpt, cardStyle);
  }, [open, noteTitle, noteFolder, excerpt, cardStyle]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopyPng = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": blob }),
        ]);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } catch {
        setSavedMsg("当前环境不支持直接复制图片，请点击「保存为 PNG」");
      }
    }, "image/png");
  };

  const handleSavePng = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const defaultName = `${(noteTitle || "wisper-card").replace(/[\\/:*?"<>|]/g, "")}.png`;
    const target = await saveExportDialog(defaultName, "PNG Image", ["png"]);
    if (!target) return;

    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const buf = new Uint8Array(await blob.arrayBuffer());
      await writeExportFile(target, buf);
      setSavedMsg("已保存为高清 PNG 图片");
      setTimeout(() => setSavedMsg(null), 2200);
    }, "image/png");
  };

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
      <div className="w-popover w-[760px] max-w-[94vw] max-h-[88vh] rounded-[12px] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="h-[46px] px-4 w-hairline-b flex items-center justify-between shrink-0">
          <span
            className="text-[13px] font-medium"
            style={{ color: "var(--w-text)" }}
          >
            分享概念卡片（PNG）
          </span>
          <div className="flex items-center gap-3">
            <div className="w-seg-track inline-flex p-[2px] rounded-[7px] text-[11.5px]">
              {(
                [
                  { id: "dark", label: "深邃黑" },
                  { id: "light", label: "极简白" },
                  { id: "silver", label: "银灰" },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  onClick={() => setCardStyle(s.id)}
                  className={`w-seg-btn px-2.5 py-[2px] rounded-[5px] cursor-pointer ${
                    cardStyle === s.id ? "active" : ""
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <button
              onClick={onClose}
              className="w-6 h-6 rounded flex items-center justify-center hover:bg-[var(--w-hover)] cursor-pointer"
              style={{ color: "var(--w-text-3)" }}
            >
              <X size={14} strokeWidth={1.6} />
            </button>
          </div>
        </div>

        {/* Body: Left Editor + Right Live PNG Preview */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <div className="w-[240px] shrink-0 p-4 w-hairline flex flex-col gap-2.5 border-t-0 border-b-0 border-l-0">
            <div className="text-[11px]" style={{ color: "var(--w-text-3)" }}>
              微调要分享的片段内容
            </div>
            <textarea
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
              className="flex-1 w-full p-2.5 rounded-[8px] text-[12.5px] leading-[1.65] outline-none resize-none w-hairline select-text"
              style={{ background: "var(--w-card)", color: "var(--w-text)" }}
            />
          </div>

          <div
            className="flex-1 overflow-auto p-5 flex items-start justify-center"
            style={{ background: "var(--w-surface)" }}
          >
            <canvas
              ref={canvasRef}
              className="rounded-[12px] shadow-md max-w-full h-auto"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="h-[52px] px-4 w-hairline-t flex items-center justify-between shrink-0">
          <span className="text-[11.5px]" style={{ color: "var(--w-text-3)" }}>
            {savedMsg ?? "2x Retina 高清渲染，支持直接粘贴或存为 PNG"}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyPng}
              className="px-3 py-1.5 rounded-[7px] text-[12px] font-medium inline-flex items-center gap-1.5 w-hairline hover:bg-[var(--w-hover)] cursor-pointer"
              style={{ background: "var(--w-card)", color: "var(--w-text)" }}
            >
              {copied ? (
                <Check size={13} strokeWidth={2} />
              ) : (
                <Copy size={13} strokeWidth={1.6} />
              )}
              <span>{copied ? "已复制图片" : "复制图片"}</span>
            </button>
            <button
              onClick={handleSavePng}
              className="px-3.5 py-1.5 rounded-[7px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              style={{
                background: "var(--w-accent)",
                color: "var(--w-accent-fg)",
              }}
            >
              <Download size={13} strokeWidth={1.7} />
              <span>保存为 PNG…</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
