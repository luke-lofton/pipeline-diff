"use client";

import { formatWeek, weekFromFilename } from "@/lib/run";
import type { DiffResult } from "@/lib/types";

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/**
 * The desktop sidebar: which two weeks are being compared, what came out of it, and the action.
 *
 * On a wide screen this is what earns the space the single centred column was wasting, and
 * because it sticks, the counts and the download button stay in view however far the change
 * list runs. Below `lg` it stacks above the results.
 */
export function SummaryPanel({
  previousFile, currentFile, diff, filesVisible, onToggleFiles, filename, onDownload, saving,
}: {
  previousFile: File;
  currentFile: File;
  diff: DiffResult;
  filesVisible: boolean;
  onToggleFiles: () => void;
  filename: string;
  onDownload: () => void;
  saving: boolean;
}) {
  const marked = diff.changes.filter((change) => change.marked);
  const sites = new Set(marked.map((change) => change.key)).size;

  const label = (file: File) => {
    const week = weekFromFilename(file.name);
    return week ? formatWeek(week) : file.name.replace(/\.xlsx?$/i, "");
  };

  const stats: Array<{ value: number; label: string }> = [
    { value: sites, label: plural(sites, "site affected", "sites affected") },
    { value: diff.counts.sitesCompared, label: "sites compared" },
  ];
  if (diff.newSites.length > 0) {
    stats.push({
      value: diff.newSites.length,
      label: plural(diff.newSites.length, "new site", "new sites"),
    });
  }
  if (diff.removedSites.length > 0) {
    stats.push({
      value: diff.removedSites.length,
      label: plural(diff.removedSites.length, "site removed", "sites removed"),
    });
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-hairline bg-surface shadow-card">
      {filesVisible ? null : (
        <div className="border-b border-hairline px-4 py-3.5">
          <Week caption="Last week" value={label(previousFile)} title={previousFile.name} />
          <div className="my-1.5 flex items-center gap-2" aria-hidden>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" className="shrink-0">
              <path
                d="M12 5v13m0 0-4.5-4.5M12 18l4.5-4.5"
                className="stroke-faint"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="h-px flex-1 bg-hairline" />
          </div>
          <Week caption="This week" value={label(currentFile)} title={currentFile.name} />
          <button
            type="button"
            onClick={onToggleFiles}
            className="mt-3 rounded-lg text-xs font-medium text-accent transition-opacity hover:opacity-75 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Change files
          </button>
        </div>
      )}

      <div className="px-4 py-4">
        <div className="flex items-baseline gap-2">
          <span className="tnum font-display text-[34px] font-semibold leading-none tracking-tight text-mark">
            {marked.length}
          </span>
          <span className="text-sm leading-tight text-muted">
            {plural(marked.length, "date changed", "dates changed")}
          </span>
        </div>

        <dl className="mt-4 space-y-1.5">
          {stats.map((stat) => (
            <div key={stat.label} className="flex items-baseline gap-2 text-xs">
              <dt className="tnum w-8 shrink-0 text-right font-medium text-ink">{stat.value}</dt>
              <dd className="text-muted">{stat.label}</dd>
            </div>
          ))}
        </dl>

        {filesVisible ? (
          <button
            type="button"
            onClick={onToggleFiles}
            className="mt-4 rounded-lg text-xs font-medium text-accent transition-opacity hover:opacity-75 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Done choosing files
          </button>
        ) : null}
      </div>

      <div className="border-t border-hairline bg-sunken px-4 py-3.5">
        <button
          type="button"
          onClick={onDownload}
          disabled={saving}
          className="w-full rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
          style={{ ["--tw-ring-offset-color" as string]: "var(--sunken)" }}
        >
          {saving ? "Building the file…" : "Download marked workbook"}
        </button>
        <p className="mt-2 break-all text-[11px] leading-relaxed text-muted">{filename}</p>
      </div>
    </div>
  );
}

function Week({ caption, value, title }: { caption: string; value: string; title: string }) {
  return (
    <div className="min-w-0" title={title}>
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
        {caption}
      </div>
      <div className="tnum truncate font-display text-sm font-semibold tracking-tight text-ink">
        {value}
      </div>
    </div>
  );
}
