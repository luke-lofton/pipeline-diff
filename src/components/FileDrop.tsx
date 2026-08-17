"use client";

import { useId, useRef, useState } from "react";
import { formatWeek, weekFromFilename } from "@/lib/run";

interface Props {
  label: string;
  hint: string;
  file: File | null;
  onPick: (file: File | null) => void;
  disabled?: boolean;
}

const ACCEPT = ".xlsx,.xlsm,.xls";

function isWorkbook(file: File): boolean {
  return /\.xls[xm]?$/i.test(file.name);
}

export function FileDrop({ label, hint, file, onPick, disabled }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [rejected, setRejected] = useState<string | null>(null);
  const describedBy = useId();

  const accept = (candidate: File | undefined) => {
    if (!candidate) return;
    if (!isWorkbook(candidate)) {
      setRejected(`“${candidate.name}” is not an Excel file.`);
      return;
    }
    setRejected(null);
    onPick(candidate);
  };

  const week = file ? weekFromFilename(file.name) : null;

  return (
    <div>
      <div
        onDragOver={(event) => {
          if (disabled) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          if (disabled) return;
          event.preventDefault();
          setDragging(false);
          accept(event.dataTransfer.files[0]);
        }}
        className={[
          "relative h-full rounded-2xl transition-colors",
          // Dashed only while empty: once a file is in, it is a filled card, not a target.
          file
            ? "border border-hairline bg-surface shadow-card"
            : "border border-dashed border-line bg-surface/60",
          dragging ? "border-accent bg-accent-soft" : "",
          disabled ? "opacity-60" : "",
        ].join(" ")}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          disabled={disabled}
          onChange={(event) => accept(event.target.files?.[0])}
        />

        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          aria-describedby={describedBy}
          className="flex h-full w-full flex-col items-start gap-1 rounded-2xl px-5 py-5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-accent">
            {label}
          </span>

          {file ? (
            <>
              <span className="mt-1 line-clamp-2 break-all text-sm font-medium leading-snug text-ink">
                {file.name}
              </span>
              <span className="tnum mt-auto pt-2 text-xs text-muted">
                {week ? `Week of ${formatWeek(week)}` : `${(file.size / 1024).toFixed(0)} KB`}
              </span>
            </>
          ) : (
            <>
              <span className="mt-4 text-[15px] font-medium leading-snug text-ink">
                Drop the file here
              </span>
              <span id={describedBy} className="mt-0.5 text-xs leading-relaxed text-muted">
                {hint}
              </span>
              <span className="mt-auto pt-3 text-xs text-faint">or click to browse</span>
            </>
          )}
        </button>

        {file && !disabled ? (
          <button
            type="button"
            onClick={() => {
              onPick(null);
              setRejected(null);
              if (inputRef.current) inputRef.current.value = "";
            }}
            aria-label={`Clear ${label} file`}
            className="absolute right-2.5 top-2.5 rounded-lg px-2 py-1 text-xs text-faint transition-colors hover:bg-sunken hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Clear
          </button>
        ) : null}
      </div>

      {rejected ? <p className="mt-2 px-1 text-xs text-mark">{rejected}</p> : null}
    </div>
  );
}
