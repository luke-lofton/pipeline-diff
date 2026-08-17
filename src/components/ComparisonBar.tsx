"use client";

import { formatWeek, weekFromFilename } from "@/lib/run";
import type { DiffResult } from "@/lib/types";

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/**
 * What replaces the drop zones once a comparison has run.
 *
 * The zones are big targets that stop earning their space the moment both files are in, and the
 * results are what the page is now about. This keeps the two weeks legible — including which
 * direction the comparison runs — and hands back the headline figure.
 */
export function ComparisonBar({
  previousFile, currentFile, diff, onChangeFiles, filesVisible,
}: {
  previousFile: File;
  currentFile: File;
  diff: DiffResult;
  onChangeFiles: () => void;
  /** When the pickers are open they already name both weeks, so this drops its own copy. */
  filesVisible: boolean;
}) {
  const marked = diff.changes.filter((change) => change.marked).length;
  const sites = new Set(
    diff.changes.filter((change) => change.marked).map((change) => change.key),
  ).size;

  const label = (file: File) => {
    const week = weekFromFilename(file.name);
    return week ? formatWeek(week) : file.name.replace(/\.xlsx?$/i, "");
  };

  return (
    <div className="rounded-2xl border border-hairline bg-surface shadow-card">
      {filesVisible ? null : (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 pb-4 pt-4">
          <div className="flex min-w-0 items-center gap-3">
            <Week caption="Last week" value={label(previousFile)} title={previousFile.name} />
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
              <path
                d="M5 12h13m0 0-4.5-4.5M18 12l-4.5 4.5"
                className="stroke-faint"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <Week caption="This week" value={label(currentFile)} title={currentFile.name} />
          </div>

          <button
            type="button"
            onClick={onChangeFiles}
            className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-sunken hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Change files
          </button>
        </div>
      )}

      <div
        className={`flex flex-wrap items-baseline gap-x-6 gap-y-2 px-5 py-3.5 ${
          filesVisible ? "" : "border-t border-hairline"
        }`}
      >
        <p className="text-sm text-ink">
          <span className="tnum text-lg font-semibold tracking-tight text-mark">{marked}</span>{" "}
          <span className="text-muted">
            {plural(marked, "date changed", "dates changed")}
            {marked > 0 ? (
              <>
                {" "}
                across {sites} {plural(sites, "site", "sites")}
              </>
            ) : null}
          </span>
        </p>
        <p className="tnum text-xs text-faint">
          {diff.counts.sitesCompared} compared
          {diff.newSites.length > 0
            ? ` · ${diff.newSites.length} ${plural(diff.newSites.length, "new site", "new sites")}`
            : ""}
          {diff.removedSites.length > 0 ? ` · ${diff.removedSites.length} removed` : ""}
        </p>

        {filesVisible ? (
          <button
            type="button"
            onClick={onChangeFiles}
            className="ml-auto shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:bg-sunken hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Done
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Week({ caption, value, title }: { caption: string; value: string; title: string }) {
  return (
    <div className="min-w-0" title={title}>
      <div className="text-[11px] font-medium uppercase tracking-[0.07em] text-faint">
        {caption}
      </div>
      <div className="truncate font-display text-sm font-semibold tracking-tight text-ink">{value}</div>
    </div>
  );
}
