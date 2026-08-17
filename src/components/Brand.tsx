/**
 * Two offset sheets, the front one carrying a mark. Small enough to read at 18px, and it says
 * "one document compared against another" without needing a label.
 */
export function Brand({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      width="18"
      height="18"
      fill="none"
      aria-hidden="true"
    >
      <rect x="3.5" y="2.5" width="12" height="16" rx="2.5" className="stroke-faint" strokeWidth="1.5" />
      <rect
        x="8.5"
        y="5.5"
        width="12"
        height="16"
        rx="2.5"
        className="fill-surface stroke-ink"
        strokeWidth="1.5"
      />
      <path d="M11.5 11h6M11.5 15h3.5" className="stroke-mark" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}
