"use client";

import type { DateChange, DiffResult, SiteListing } from "@/lib/types";

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/** Section shell. One hairline card — the content does the structuring, not nested boxes. */
function Panel({
  title, count, note, children,
}: {
  title: string;
  count?: number;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-hairline bg-surface shadow-card">
      <header className="px-5 pb-3 pt-4">
        <div className="flex items-baseline gap-2">
          <h3 className="text-[13px] font-semibold tracking-tight text-ink">{title}</h3>
          {count !== undefined ? (
            <span className="tnum text-[11px] font-medium text-faint">{count}</span>
          ) : null}
        </div>
        {note ? <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted">{note}</p> : null}
      </header>
      {children}
    </section>
  );
}

/** Shared column template so dates line up down the whole list, not just within a site. */
const ROW = "grid grid-cols-[minmax(0,1fr)_auto_0.9rem_auto_2.75rem] items-baseline gap-x-3";

function ChangeRow({ change }: { change: DateChange }) {
  return (
    <div className={`${ROW} py-[7px] pl-5 pr-5 text-sm`}>
      <div className="truncate text-muted">
        {change.columnLabel}
        {change.kind === "scheduled" ? (
          <> <span className="text-xs text-faint">newly scheduled</span></>
        ) : null}
        {change.kind === "cleared" ? (
          <> <span className="text-xs text-faint">date removed</span></>
        ) : null}
      </div>
      <div className="tnum text-faint">{change.beforeText}</div>
      <div aria-hidden className="text-center text-faint">→</div>
      <div className="tnum font-medium text-mark">{change.afterText}</div>
      <div className="tnum text-right text-xs text-muted">
        {change.daysMoved === null ? "" : `${change.daysMoved > 0 ? "+" : ""}${change.daysMoved}d`}
      </div>
    </div>
  );
}

/** One site's changes, so a whole-schedule shift reads as a single event rather than four. */
function SiteGroup({ changes }: { changes: DateChange[] }) {
  const { storeName, standNumber } = changes[0];
  return (
    <div className="border-t border-hairline py-2.5 first:border-t-0">
      <div className="flex items-baseline justify-between gap-3 px-5 pb-1">
        <h4 className="truncate text-sm font-semibold tracking-tight text-ink">{storeName}</h4>
        {standNumber ? (
          <span className="tnum shrink-0 text-xs text-faint">Stand {standNumber}</span>
        ) : null}
      </div>
      {changes.map((change) => (
        <ChangeRow key={change.column} change={change} />
      ))}
    </div>
  );
}

function SiteRows({ sites }: { sites: SiteListing[] }) {
  return (
    <ul className="pb-1">
      {sites.map((site) => (
        <li
          key={site.key}
          className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-t border-hairline px-5 py-2.5"
        >
          <span className="text-sm text-ink">{site.storeName}</span>
          <span className="text-xs text-muted">
            {[site.address, site.contractStatus, site.developmentStatus].filter(Boolean).join(" · ")}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Results({ diff }: { diff: DiffResult }) {
  const marked = diff.changes.filter((change) => change.marked);
  const notes = diff.changes.filter((change) => change.kind === "buildMethod");

  const bySite = new Map<string, DateChange[]>();
  for (const change of marked) {
    const existing = bySite.get(change.key);
    if (existing) existing.push(change);
    else bySite.set(change.key, [change]);
  }

  return (
    <div className="space-y-4">
      <Panel
        title="Dates that moved"
        count={marked.length || undefined}
        note="These are the cells marked red in the output."
      >
        {marked.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-muted">
            No key dates changed between these two files.
          </p>
        ) : (
          <div className="pb-1">
            {[...bySite.entries()].map(([key, changes]) => (
              <SiteGroup key={key} changes={changes} />
            ))}
          </div>
        )}
      </Panel>

      {notes.length > 0 ? (
        <Panel
          title="Build method notes"
          count={notes.length}
          note="Not schedule changes, so not marked red. An N/A building drop means a stick build rather than modular."
        >
          <div className="pb-1">
            {notes.map((change) => (
              <div
                key={`${change.key}-${change.column}`}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-t border-hairline px-5 py-2.5"
              >
                <span className="text-sm text-ink">{change.storeName}</span>
                <span className="tnum text-xs text-muted">
                  {change.columnLabel}: {change.beforeText} → {change.afterText}
                </span>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      {diff.newSites.length > 0 ? (
        <Panel
          title={plural(diff.newSites.length, "New site", "New sites")}
          count={diff.newSites.length}
          note="Not on last week's file, so nothing is marked — there is no previous date to compare."
        >
          <SiteRows sites={diff.newSites} />
        </Panel>
      ) : null}

      {diff.removedSites.length > 0 ? (
        <Panel
          title="No longer on the file"
          count={diff.removedSites.length}
          note="On last week's file but not this week's."
        >
          <SiteRows sites={diff.removedSites} />
        </Panel>
      ) : null}

      {diff.newSites.length > 0 && diff.removedSites.length > 0 ? (
        <p className="px-1 text-xs text-faint">
          A store whose name was changed will appear in both lists above.
        </p>
      ) : null}
    </div>
  );
}
