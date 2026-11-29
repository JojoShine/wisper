import { useEffect, useRef, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
}

interface AppleSelectProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  minWidth?: number;
}

export function AppleSelect({
  value,
  options,
  onChange,
  minWidth = 152,
}: AppleSelectProps) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const selected = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const idx = Math.max(
      0,
      options.findIndex((o) => o.value === value)
    );
    setHighlightIdx(idx);

    const onDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightIdx((i) => (i + 1) % options.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightIdx((i) => (i - 1 + options.length) % options.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const opt = options[highlightIdx];
        if (opt) {
          onChange(opt.value);
          setOpen(false);
        }
      }
    };

    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, options, value, highlightIdx, onChange]);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        style={{
          minWidth,
          background: "var(--w-surface)",
          color: "var(--w-text)",
          border: "0.5px solid var(--w-border-strong)",
          boxShadow: "0 1px 2px rgba(0,0,0,0.04)",
        }}
        className="h-[28px] px-2.5 rounded-[7px] text-[12px] flex items-center justify-between gap-2 transition-colors hover:bg-[var(--w-hover)] cursor-pointer"
      >
        <span className="truncate font-medium">{selected?.label ?? value}</span>
        <ChevronsUpDown
          size={12}
          strokeWidth={1.7}
          className="shrink-0"
          style={{ color: "var(--w-text-3)" }}
        />
      </button>

      {open && (
        <div
          className="w-popover absolute right-0 top-[34px] z-50 min-w-[180px] rounded-[9px] p-1 space-y-0.5"
          role="listbox"
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === highlightIdx;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setHighlightIdx(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-[6px] flex items-center justify-between gap-2.5 text-[12px] transition-colors cursor-pointer"
                style={{
                  background: isHighlighted ? "var(--w-active)" : "transparent",
                  color: isSelected ? "var(--w-accent)" : "var(--w-text)",
                  fontWeight: isSelected ? 500 : 400,
                }}
              >
                <div className="min-w-0">
                  <div className="truncate">{opt.label}</div>
                  {opt.description && (
                    <div
                      className="text-[10.5px] truncate"
                      style={{ color: "var(--w-text-3)" }}
                    >
                      {opt.description}
                    </div>
                  )}
                </div>
                <span className="w-3.5 flex items-center justify-center shrink-0">
                  {isSelected && <Check size={12.5} strokeWidth={2} />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
