import {
  EditorState,
  StateEffect,
  StateField,
  type Range,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  WidgetType,
} from "@codemirror/view";
import katex from "katex";
import mermaid from "mermaid";
import { readVaultAssetDataUrl } from "../api";

export const refreshThemeEffect = StateEffect.define<string>();

let currentNotePathForAssets: string | undefined;
export function setCurrentNotePathForAssets(notePath?: string) {
  currentNotePathForAssets = notePath;
}

const imageDataUrlCache = new Map<string, string>();

let mermaidSeq = 0;
let lastMermaidTheme = "";
const mermaidSvgCache = new Map<string, string>();

function getResolvedTheme(): "light" | "dark" {
  return document.documentElement.getAttribute("data-theme") === "dark"
    ? "dark"
    : "light";
}

function ensureMermaidTheme(theme: "light" | "dark") {
  if (lastMermaidTheme === theme) return;
  lastMermaidTheme = theme;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "loose",
    theme: theme === "dark" ? "dark" : "neutral",
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif',
    themeVariables:
      theme === "dark"
        ? {
            background: "transparent",
            primaryColor: "#2C2C30",
            primaryTextColor: "#F2F2F7",
            primaryBorderColor: "#48484E",
            lineColor: "#8E8E93",
            secondaryColor: "#242428",
            tertiaryColor: "#1C1C1E",
          }
        : {
            background: "transparent",
            primaryColor: "#FFFFFF",
            primaryTextColor: "#1D1D1F",
            primaryBorderColor: "#D1D1D6",
            lineColor: "#86868B",
            secondaryColor: "#F5F5F7",
            tertiaryColor: "#FAFAFC",
          },
  });
}

// ---------- Widgets ----------

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-md-bullet";
    span.textContent = "•";
    return span;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean, readonly pos: number) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.pos === this.pos;
  }
  toDOM(view: EditorView) {
    const btn = document.createElement("span");
    btn.className = `w-md-checkbox ${this.checked ? "checked" : ""}`;
    btn.setAttribute("role", "checkbox");
    btn.setAttribute("aria-checked", String(this.checked));
    btn.innerHTML = this.checked
      ? `<svg width="9" height="9" viewBox="0 0 12 12" fill="none"><path d="M2.2 6.2L4.8 8.8L9.8 3.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`
      : "";
    btn.onmousedown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const line = view.state.doc.lineAt(this.pos);
      const m = /^(\s*[-*+]\s+)\[([ xX])\]/.exec(line.text);
      if (m) {
        const bracketPos = line.from + m[1].length + 1;
        const nextChar = m[2].toLowerCase() === "x" ? " " : "x";
        view.dispatch({
          changes: { from: bracketPos, to: bracketPos + 1, insert: nextChar },
        });
      }
    };
    return btn;
  }
  ignoreEvent() {
    return true;
  }
}

class HrWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const hr = document.createElement("hr");
    hr.className = "w-md-hr";
    return hr;
  }
}

class ImageBlockWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly from: number
  ) {
    super();
  }
  eq(other: ImageBlockWidget) {
    return other.src === this.src && other.alt === this.alt;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "w-md-image-wrap";

    const img = document.createElement("img");
    img.className = "w-md-image";
    img.alt = this.alt || this.src;
    img.title = "点击编辑图片 Markdown 源码";

    const isRemote = /^https?:\/\/|^data:/i.test(this.src);
    if (isRemote) {
      img.src = this.src;
    } else {
      const cacheKey = `${currentNotePathForAssets ?? ""}::${this.src}`;
      const cached = imageDataUrlCache.get(cacheKey);
      if (cached) {
        img.src = cached;
      } else {
        img.style.minHeight = "64px";
        readVaultAssetDataUrl(this.src, currentNotePathForAssets)
          .then((dataUrl) => {
            imageDataUrlCache.set(cacheKey, dataUrl);
            img.src = dataUrl;
          })
          .catch(() => {
            wrap.innerHTML = `<div class="text-[12px] px-3 py-2 rounded-lg w-hairline" style="color:var(--w-text-3);background:var(--w-surface)">未找到本地图片：${this.src}</div>`;
          });
      }
    }

    img.onmousedown = (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.from + 2 } });
      view.focus();
    };

    wrap.appendChild(img);
    if (this.alt && this.alt !== "image") {
      const cap = document.createElement("span");
      cap.className = "w-md-image-caption";
      cap.textContent = this.alt;
      wrap.appendChild(cap);
    }
    return wrap;
  }
}

function createInlineMath(tex: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "w-md-math-inline";
  try {
    span.innerHTML = katex.renderToString(tex, {
      displayMode: false,
      throwOnError: false,
    });
  } catch {
    span.textContent = `$${tex}$`;
  }
  return span;
}

class MathInlineWidget extends WidgetType {
  constructor(readonly tex: string, readonly from: number) {
    super();
  }
  eq(other: MathInlineWidget) {
    return other.tex === this.tex;
  }
  toDOM(view: EditorView) {
    const span = createInlineMath(this.tex);
    span.onmousedown = (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.from + 1 } });
      view.focus();
    };
    return span;
  }
}

class MathBlockWidget extends WidgetType {
  constructor(readonly tex: string, readonly from: number) {
    super();
  }
  eq(other: MathBlockWidget) {
    return other.tex === this.tex;
  }
  toDOM(view: EditorView) {
    const div = document.createElement("div");
    div.className = "w-md-math-block";
    div.title = "点击编辑 LaTeX 数学公式";
    try {
      div.innerHTML = katex.renderToString(this.tex, {
        displayMode: true,
        throwOnError: false,
      });
    } catch {
      div.textContent = this.tex;
    }
    div.onmousedown = (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.from + 2 } });
      view.focus();
    };
    return div;
  }
  ignoreEvent() {
    return false;
  }
}

class MermaidWidget extends WidgetType {
  constructor(
    readonly code: string,
    readonly theme: "light" | "dark",
    readonly from: number
  ) {
    super();
  }
  eq(other: MermaidWidget) {
    return other.code === this.code && other.theme === this.theme;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "w-md-mermaid";
    wrap.title = "点击编辑 Mermaid 源码";

    const cacheKey = `${this.theme}::${this.code}`;
    const cached = mermaidSvgCache.get(cacheKey);

    if (cached) {
      wrap.innerHTML = cached;
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "text-[12px] py-3";
      placeholder.style.color = "var(--w-text-3)";
      placeholder.textContent = "渲染 Mermaid 图表中…";
      wrap.appendChild(placeholder);

      ensureMermaidTheme(this.theme);
      const id = `wisper-mmd-${++mermaidSeq}`;
      mermaid
        .render(id, this.code)
        .then(({ svg }) => {
          mermaidSvgCache.set(cacheKey, svg);
          wrap.innerHTML = svg;
        })
        .catch((err) => {
          wrap.innerHTML = `<div style="color:var(--w-amber);font-size:12px;font-family:var(--w-font-mono);white-space:pre-wrap;">Mermaid 语法待完善：${String(
            err?.message || err
          ).slice(0, 140)}</div>`;
        });
    }

    wrap.onmousedown = (e) => {
      e.preventDefault();
      const targetPos = Math.min(this.from + 11, view.state.doc.length);
      view.dispatch({ selection: { anchor: targetPos } });
      view.focus();
    };

    return wrap;
  }
  ignoreEvent() {
    return false;
  }
}

function renderTableCell(cell: HTMLTableCellElement, text: string) {
  // Keep dollar signs inside code spans literal.
  const inline = /`([^`]+)`|(?<![\\$])\$(?!\$)((?:\\.|[^$`\\])+)\$(?!\$)/g;
  let offset = 0;
  let match: RegExpExecArray | null;
  while ((match = inline.exec(text)) !== null) {
    const [source, code, math] = match;
    cell.append(text.slice(offset, match.index));
    if (code !== undefined) {
      const element = document.createElement("code");
      element.className = "cm-md-code";
      element.textContent = code;
      cell.appendChild(element);
    } else {
      const tex = math.trim();
      cell.append(tex ? createInlineMath(tex) : source);
    }
    offset = inline.lastIndex;
  }
  cell.append(text.slice(offset));
}

class TableWidget extends WidgetType {
  constructor(readonly rawLines: string[], readonly from: number) {
    super();
  }
  eq(other: TableWidget) {
    return (
      other.rawLines.length === this.rawLines.length &&
      other.rawLines.every((l, i) => l === this.rawLines[i])
    );
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "w-md-table-wrap";
    wrap.title = "点击编辑 Markdown 表格";

    const parseRow = (line: string) =>
      line
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((c) => c.trim());

    const headers = parseRow(this.rawLines[0] ?? "");
    const bodyRows = this.rawLines.slice(2).map(parseRow);

    const table = document.createElement("table");
    table.className = "w-md-table";

    const thead = document.createElement("thead");
    const trHead = document.createElement("tr");
    for (const h of headers) {
      const th = document.createElement("th");
      renderTableCell(th, h);
      trHead.appendChild(th);
    }
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    for (const row of bodyRows) {
      const tr = document.createElement("tr");
      headers.forEach((_, idx) => {
        const td = document.createElement("td");
        renderTableCell(td, row[idx] ?? "");
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);

    wrap.onmousedown = (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.from + 1 } });
      view.focus();
    };

    return wrap;
  }
}

// ---------- Live Preview Parser & Decoration Builder ----------

function selectionOverlaps(state: EditorState, from: number, to: number): boolean {
  const sel = state.selection.main;
  return sel.from <= to && sel.to >= from;
}

function isTableSeparator(line: string): boolean {
  const t = line.trim();
  if (!t.includes("|")) return false;
  const cells = t
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
  return (
    cells.length >= 2 &&
    cells.every((c) => /^:?-{2,}:?$/.test(c))
  );
}

function addInlineDecorations(
  decos: Range<Decoration>[],
  state: EditorState,
  lineFrom: number,
  text: string,
  lineActive: boolean,
  startOffset = 0
) {
  // Track occupied character intervals on this line to avoid overlapping replaces
  const occupied: Array<[number, number]> =
    startOffset > 0 ? [[lineFrom, lineFrom + startOffset]] : [];
  const isFree = (s: number, e: number) =>
    !occupied.some(([a, b]) => s < b && e > a);
  const claim = (s: number, e: number) => occupied.push([s, e]);

  let m: RegExpExecArray | null;

  // 1. Inline code `...` (highest priority so symbols inside code aren't parsed as math/italic)
  const codeRe = /`([^`\n]+)`/g;
  while ((m = codeRe.exec(text)) !== null) {
    const s = lineFrom + m.index;
    const e = s + m[0].length;
    if (!isFree(s, e)) continue;
    claim(s, e);
    if (lineActive || selectionOverlaps(state, s, e)) {
      decos.push(Decoration.mark({ class: "cm-md-code" }).range(s, e));
    } else {
      decos.push(Decoration.replace({}).range(s, s + 1));
      decos.push(Decoration.mark({ class: "cm-md-code" }).range(s + 1, e - 1));
      decos.push(Decoration.replace({}).range(e - 1, e));
    }
  }

  // 2. [[WikiLinks]]
  const wikiRe = /\[\[([^\]\n]+)\]\]/g;
  while ((m = wikiRe.exec(text)) !== null) {
    const s = lineFrom + m.index;
    const e = s + m[0].length;
    if (!isFree(s, e)) continue;
    claim(s, e);
    const target = m[1].split("|")[0].trim();
    decos.push(
      Decoration.mark({
        class: "cm-wikilink",
        attributes: { "data-wikilink": target },
      }).range(s, e)
    );
  }

  // 3. Inline Math $...$ (avoid $$)
  const mathRe = /(?<!\$)\$(?!\$)([^$\n]+?)(?<!\$)\$(?!\$)/g;
  while ((m = mathRe.exec(text)) !== null) {
    const s = lineFrom + m.index;
    const e = s + m[0].length;
    const tex = m[1].trim();
    if (!tex || !isFree(s, e)) continue;
    claim(s, e);
    if (lineActive || selectionOverlaps(state, s, e)) {
      decos.push(Decoration.mark({ class: "cm-md-code" }).range(s, e));
    } else {
      decos.push(
        Decoration.replace({ widget: new MathInlineWidget(tex, s) }).range(s, e)
      );
    }
  }

  // 4. Markdown Links: External [text](https://...) OR Local Attachment [text](assets/file.pdf)
  const linkRe = /(?<!\!)\[([^\]\n]+)\]\(([^)\n]+)\)/g;
  while ((m = linkRe.exec(text)) !== null) {
    const s = lineFrom + m.index;
    const e = s + m[0].length;
    const labelEnd = s + 1 + m[1].length;
    if (!isFree(s, e)) continue;
    claim(s, e);
    const target = m[2].trim();
    const isRemote = /^https?:\/\//i.test(target);
    const cls = isRemote ? "cm-md-link" : "cm-md-attachment";
    const attrs: Record<string, string> = isRemote
      ? { "data-external-link": target }
      : { "data-local-attachment": target };
    if (lineActive || selectionOverlaps(state, s, e)) {
      decos.push(Decoration.mark({ class: "cm-md-syntax" }).range(s, s + 1));
      decos.push(
        Decoration.mark({ class: cls, attributes: attrs }).range(s + 1, labelEnd)
      );
      decos.push(Decoration.mark({ class: "cm-md-syntax" }).range(labelEnd, e));
    } else {
      decos.push(Decoration.replace({}).range(s, s + 1));
      decos.push(
        Decoration.mark({ class: cls, attributes: attrs }).range(s + 1, labelEnd)
      );
      decos.push(Decoration.replace({}).range(labelEnd, e));
    }
  }

  // 5. Bold Italic ***...***
  const biRe = /\*\*\*([^*\n]+)\*\*\*/g;
  while ((m = biRe.exec(text)) !== null) {
    const s = lineFrom + m.index;
    const e = s + m[0].length;
    if (!isFree(s, e)) continue;
    claim(s, e);
    if (lineActive) {
      decos.push(Decoration.mark({ class: "cm-md-syntax" }).range(s, s + 3));
      decos.push(Decoration.mark({ class: "cm-md-strong cm-md-em" }).range(s + 3, e - 3));
      decos.push(Decoration.mark({ class: "cm-md-syntax" }).range(e - 3, e));
    } else {
      decos.push(Decoration.replace({}).range(s, s + 3));
      decos.push(Decoration.mark({ class: "cm-md-strong cm-md-em" }).range(s + 3, e - 3));
      decos.push(Decoration.replace({}).range(e - 3, e));
    }
  }

  // 6. Bold **...** or __...__
  const boldRe = /(\*\*|__)([^*\n_]+?)\1/g;
  while ((m = boldRe.exec(text)) !== null) {
    const s = lineFrom + m.index;
    const e = s + m[0].length;
    if (!isFree(s, e)) continue;
    claim(s, e);
    if (lineActive) {
      decos.push(Decoration.mark({ class: "cm-md-syntax" }).range(s, s + 2));
      decos.push(Decoration.mark({ class: "cm-md-strong" }).range(s + 2, e - 2));
      decos.push(Decoration.mark({ class: "cm-md-syntax" }).range(e - 2, e));
    } else {
      decos.push(Decoration.replace({}).range(s, s + 2));
      decos.push(Decoration.mark({ class: "cm-md-strong" }).range(s + 2, e - 2));
      decos.push(Decoration.replace({}).range(e - 2, e));
    }
  }

  // 7. Italic *...* (not list marker, not empty)
  const italicRe = /(?<!\*)\*(?!\s|\*)([^*\n]+?)(?<!\s)\*(?!\*)/g;
  while ((m = italicRe.exec(text)) !== null) {
    const s = lineFrom + m.index;
    const e = s + m[0].length;
    if (!isFree(s, e)) continue;
    claim(s, e);
    if (lineActive) {
      decos.push(Decoration.mark({ class: "cm-md-syntax" }).range(s, s + 1));
      decos.push(Decoration.mark({ class: "cm-md-em" }).range(s + 1, e - 1));
      decos.push(Decoration.mark({ class: "cm-md-syntax" }).range(e - 1, e));
    } else {
      decos.push(Decoration.replace({}).range(s, s + 1));
      decos.push(Decoration.mark({ class: "cm-md-em" }).range(s + 1, e - 1));
      decos.push(Decoration.replace({}).range(e - 1, e));
    }
  }

  // 8. Strikethrough ~~...~~
  const strikeRe = /~~([^~\n]+)~~/g;
  while ((m = strikeRe.exec(text)) !== null) {
    const s = lineFrom + m.index;
    const e = s + m[0].length;
    if (!isFree(s, e)) continue;
    claim(s, e);
    if (lineActive) {
      decos.push(Decoration.mark({ class: "cm-md-syntax" }).range(s, s + 2));
      decos.push(Decoration.mark({ class: "cm-md-strike" }).range(s + 2, e - 2));
      decos.push(Decoration.mark({ class: "cm-md-syntax" }).range(e - 2, e));
    } else {
      decos.push(Decoration.replace({}).range(s, s + 2));
      decos.push(Decoration.mark({ class: "cm-md-strike" }).range(s + 2, e - 2));
      decos.push(Decoration.replace({}).range(e - 2, e));
    }
  }

  // 9. Highlight ==...==
  const hlRe = /==([^=\n]+)==/g;
  while ((m = hlRe.exec(text)) !== null) {
    const s = lineFrom + m.index;
    const e = s + m[0].length;
    if (!isFree(s, e)) continue;
    claim(s, e);
    if (lineActive) {
      decos.push(Decoration.mark({ class: "cm-md-syntax" }).range(s, s + 2));
      decos.push(Decoration.mark({ class: "cm-md-highlight" }).range(s + 2, e - 2));
      decos.push(Decoration.mark({ class: "cm-md-syntax" }).range(e - 2, e));
    } else {
      decos.push(Decoration.replace({}).range(s, s + 2));
      decos.push(Decoration.mark({ class: "cm-md-highlight" }).range(s + 2, e - 2));
      decos.push(Decoration.replace({}).range(e - 2, e));
    }
  }
}

function buildLivePreviewDecorations(state: EditorState): DecorationSet {
  const doc = state.doc;
  const decos: Range<Decoration>[] = [];
  const totalLines = doc.lines;
  const theme = getResolvedTheme();

  let lineNo = 1;
  while (lineNo <= totalLines) {
    const line = doc.line(lineNo);
    const trimmed = line.text.trim();

    // 1. Fenced Code Blocks (```lang ... ```) including Mermaid
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim().toLowerCase();
      let endLineNo = lineNo + 1;
      let foundClose = false;
      while (endLineNo <= totalLines) {
        if (doc.line(endLineNo).text.trim().startsWith("```")) {
          foundClose = true;
          break;
        }
        endLineNo++;
      }

      const endLine = doc.line(foundClose ? endLineNo : totalLines);
      const blockFrom = line.from;
      const blockTo = endLine.to;

      if (foundClose && lang === "mermaid" && !selectionOverlaps(state, blockFrom, blockTo)) {
        const innerLines: string[] = [];
        for (let k = lineNo + 1; k < endLineNo; k++) {
          innerLines.push(doc.line(k).text);
        }
        const code = innerLines.join("\n").trim();
        if (code) {
          decos.push(
            Decoration.replace({
              widget: new MermaidWidget(code, theme, blockFrom),
              block: true,
            }).range(blockFrom, blockTo)
          );
          lineNo = endLineNo + 1;
          continue;
        }
      }

      // Styled code block lines (for normal code or active mermaid editing)
      const lastIdx = foundClose ? endLineNo : totalLines;
      for (let k = lineNo; k <= lastIdx; k++) {
        const cl = doc.line(k);
        const cls =
          k === lineNo
            ? "cm-md-codeblock-line cm-md-codeblock-start"
            : k === lastIdx && foundClose
            ? "cm-md-codeblock-line cm-md-codeblock-end"
            : "cm-md-codeblock-line cm-md-codeblock-mid";
        decos.push(Decoration.line({ class: cls }).range(cl.from));
      }

      lineNo = lastIdx + 1;
      continue;
    }

    // 2. Display Math Blocks ($$ ... $$)
    if (trimmed.startsWith("$$")) {
      // Single-line $$ expr $$
      if (trimmed.length > 4 && trimmed.endsWith("$$")) {
        const tex = trimmed.slice(2, -2).trim();
        if (tex && !selectionOverlaps(state, line.from, line.to)) {
          decos.push(
            Decoration.replace({
              widget: new MathBlockWidget(tex, line.from),
              block: true,
            }).range(line.from, line.to)
          );
          lineNo++;
          continue;
        }
      } else {
        // Multi-line $$ ... $$
        let endLineNo = lineNo + 1;
        let foundClose = false;
        while (endLineNo <= totalLines) {
          if (doc.line(endLineNo).text.trim().endsWith("$$")) {
            foundClose = true;
            break;
          }
          endLineNo++;
        }
        if (foundClose) {
          const endLine = doc.line(endLineNo);
          if (!selectionOverlaps(state, line.from, endLine.to)) {
            const inner: string[] = [];
            for (let k = lineNo + 1; k < endLineNo; k++) {
              inner.push(doc.line(k).text);
            }
            const tex = inner.join("\n").trim();
            if (tex) {
              decos.push(
                Decoration.replace({
                  widget: new MathBlockWidget(tex, line.from),
                  block: true,
                }).range(line.from, endLine.to)
              );
              lineNo = endLineNo + 1;
              continue;
            }
          }
        }
      }
    }

    // 3. GFM Tables
    if (
      trimmed.includes("|") &&
      lineNo + 1 <= totalLines &&
      isTableSeparator(doc.line(lineNo + 1).text)
    ) {
      let endLineNo = lineNo + 1;
      while (
        endLineNo + 1 <= totalLines &&
        doc.line(endLineNo + 1).text.trim().includes("|") &&
        doc.line(endLineNo + 1).text.trim() !== ""
      ) {
        endLineNo++;
      }
      const endLine = doc.line(endLineNo);
      if (!selectionOverlaps(state, line.from, endLine.to)) {
        const rawLines: string[] = [];
        for (let k = lineNo; k <= endLineNo; k++) {
          rawLines.push(doc.line(k).text);
        }
        decos.push(
          Decoration.replace({
            widget: new TableWidget(rawLines, line.from),
            block: true,
          }).range(line.from, endLine.to)
        );
        lineNo = endLineNo + 1;
        continue;
      }
    }

    const lineActive = selectionOverlaps(state, line.from, line.to);

    // 3.5 Standalone Image Line: ![alt](src) or Obsidian ![[image.png]]
    if (!lineActive) {
      const mdImgMatch = /^!\[([^\]\n]*)\]\(([^)\n]+)\)$/.exec(trimmed);
      if (mdImgMatch) {
        decos.push(
          Decoration.replace({
            widget: new ImageBlockWidget(
              mdImgMatch[2].trim(),
              mdImgMatch[1].trim(),
              line.from
            ),
            block: true,
          }).range(line.from, line.to)
        );
        lineNo++;
        continue;
      }
      const obsImgMatch = /^!\[\[([^\]|\n]+)(?:\|([^\]\n]*))?\]\]$/.exec(trimmed);
      if (
        obsImgMatch &&
        /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(obsImgMatch[1].trim())
      ) {
        decos.push(
          Decoration.replace({
            widget: new ImageBlockWidget(
              obsImgMatch[1].trim(),
              (obsImgMatch[2] || "").trim(),
              line.from
            ),
            block: true,
          }).range(line.from, line.to)
        );
        lineNo++;
        continue;
      }
    }

    // 4. Horizontal Rule (--- / *** / ___)
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed) && !lineActive) {
      decos.push(
        Decoration.replace({ widget: new HrWidget(), block: true }).range(
          line.from,
          line.to
        )
      );
      lineNo++;
      continue;
    }

    // 5. Headings (# .. ######)
    const headingMatch = /^(#{1,6})(\s+)/.exec(line.text);
    if (headingMatch) {
      const level = headingMatch[1].length;
      decos.push(Decoration.line({ class: `cm-md-h${level}` }).range(line.from));
      const markerEnd = line.from + headingMatch[0].length;
      if (lineActive) {
        decos.push(
          Decoration.mark({ class: "cm-md-syntax" }).range(line.from, markerEnd)
        );
      } else {
        decos.push(Decoration.replace({}).range(line.from, markerEnd));
      }
      addInlineDecorations(
        decos,
        state,
        line.from,
        line.text,
        lineActive,
        headingMatch[0].length
      );
      lineNo++;
      continue;
    }

    // 6. Blockquotes (> ...)
    const quoteMatch = /^(\s*>\s?)/.exec(line.text);
    if (quoteMatch) {
      decos.push(Decoration.line({ class: "cm-md-blockquote" }).range(line.from));
      const markerEnd = line.from + quoteMatch[0].length;
      if (lineActive) {
        decos.push(
          Decoration.mark({ class: "cm-md-syntax" }).range(line.from, markerEnd)
        );
      } else {
        decos.push(Decoration.replace({}).range(line.from, markerEnd));
      }
      addInlineDecorations(
        decos,
        state,
        line.from,
        line.text,
        lineActive,
        quoteMatch[0].length
      );
      lineNo++;
      continue;
    }

    // 7. Task Lists (- [ ] / - [x] / * [ ])
    const taskMatch = /^(\s*)([-*+]\s+\[([ xX])\]\s+)/.exec(line.text);
    if (taskMatch) {
      const indentLen = taskMatch[1].length;
      const checked = taskMatch[3].toLowerCase() === "x";
      const markerStart = line.from + indentLen;
      const markerEnd = line.from + taskMatch[0].length;
      decos.push(Decoration.line({ class: "cm-md-list-line" }).range(line.from));
      decos.push(
        Decoration.replace({
          widget: new CheckboxWidget(checked, line.from),
        }).range(markerStart, markerEnd)
      );
      if (checked && markerEnd < line.to) {
        decos.push(
          Decoration.mark({ class: "cm-md-task-done" }).range(markerEnd, line.to)
        );
      }
      addInlineDecorations(
        decos,
        state,
        line.from,
        line.text,
        lineActive,
        taskMatch[0].length
      );
      lineNo++;
      continue;
    }

    // 8. Unordered Lists (- / * / +)
    const ulMatch = /^(\s*)([-*+]\s+)/.exec(line.text);
    if (ulMatch) {
      const indentLen = ulMatch[1].length;
      const markerStart = line.from + indentLen;
      const markerEnd = line.from + ulMatch[0].length;
      decos.push(Decoration.line({ class: "cm-md-list-line" }).range(line.from));
      if (lineActive) {
        decos.push(
          Decoration.mark({ class: "cm-md-syntax" }).range(markerStart, markerEnd)
        );
      } else {
        decos.push(
          Decoration.replace({ widget: new BulletWidget() }).range(
            markerStart,
            markerEnd
          )
        );
      }
      addInlineDecorations(
        decos,
        state,
        line.from,
        line.text,
        lineActive,
        ulMatch[0].length
      );
      lineNo++;
      continue;
    }

    // 9. Ordered Lists (1. / 2. / 10.)
    const olMatch = /^(\s*)(\d+\.\s+)/.exec(line.text);
    if (olMatch) {
      const indentLen = olMatch[1].length;
      const markerStart = line.from + indentLen;
      const markerEnd = line.from + olMatch[0].length;
      decos.push(Decoration.line({ class: "cm-md-list-line" }).range(line.from));
      decos.push(
        Decoration.mark({ class: "cm-md-order-num" }).range(
          markerStart,
          markerEnd
        )
      );
      addInlineDecorations(
        decos,
        state,
        line.from,
        line.text,
        lineActive,
        olMatch[0].length
      );
      lineNo++;
      continue;
    }

    // 10. Normal paragraph inline syntax
    addInlineDecorations(decos, state, line.from, line.text, lineActive);
    lineNo++;
  }

  return Decoration.set(decos, true);
}

export const markdownLivePreviewField = StateField.define<DecorationSet>({
  create(state) {
    return buildLivePreviewDecorations(state);
  },
  update(decos, tr) {
    const themeChanged = tr.effects.some((e) => e.is(refreshThemeEffect));
    if (tr.docChanged || tr.selection || themeChanged) {
      return buildLivePreviewDecorations(tr.state);
    }
    return decos;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export const appleEditorTheme = EditorView.theme({
  "&": {
    color: "var(--w-text-2)",
    backgroundColor: "transparent",
  },
  ".cm-content": {
    caretColor: "var(--w-accent)",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--w-accent)",
    borderLeftWidth: "1.8px",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
    {
      backgroundColor: "color-mix(in srgb, var(--w-accent) 18%, transparent)",
    },
});
