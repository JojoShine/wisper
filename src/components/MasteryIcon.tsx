import type { MasteryStatus } from "../types";

interface MasteryIconProps {
  status: MasteryStatus;
  size?: number;
  className?: string;
}

export function masteryLabel(status: MasteryStatus): string {
  switch (status) {
    case "todo":
      return "待掌握";
    case "learning":
      return "学习中";
    case "mastered":
      return "已掌握";
  }
}

export function MasteryIcon({
  status,
  size = 10.5,
  className = "",
}: MasteryIconProps) {
  const color =
    status === "todo"
      ? "var(--w-text-4)"
      : status === "learning"
      ? "var(--w-text-2)"
      : "var(--w-text-3)";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 12 12"
      fill="none"
      className={`shrink-0 ${className}`}
      style={{ color }}
      aria-label={masteryLabel(status)}
    >
      {status === "todo" && (
        <circle cx="6" cy="6" r="4.2" stroke="currentColor" strokeWidth="1.3" />
      )}
      {status === "learning" && (
        <>
          <circle cx="6" cy="6" r="4.2" stroke="currentColor" strokeWidth="1.3" />
          <path d="M6 1.8A4.2 4.2 0 0 1 6 10.2Z" fill="currentColor" />
        </>
      )}
      {status === "mastered" && (
        <circle cx="6" cy="6" r="4.2" fill="currentColor" />
      )}
    </svg>
  );
}
