"use client";

import type { DateChange, DiffResult, SiteListing } from "@/lib/types";

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

/** Section shell. One hairline card, no nested boxes — the content does the structuring. */
function Panel({
  title, note, children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-hairline bg-surface shadow-card">
      <header className="px-5 pb-3 pt-4">
        <h3 className="text-[13px] font-semibold tracking-tight text-ink">{title}</h3>
        {note ? <p className="mt-1 text-xs leading-relaxed text-muted">{note}</p> : null}
      </header>
      {children}
    </section>
  );
}

/**
 * Summary figures as one strip rather than four cards.
 *
 * The count of changed dates is the number that matters, so it carries the emphasis and the
 * colour; the rest are context and stay quiet.
 */
function Summary({ marked, sites, compared, newSites }: {
  marked: number; sites: number; compared: number; newSites: number;
}) {
  const rest = [
    { value: sites, label: plural(sites, "site affected", "sites affected") },
    { value: compared, label: "sites compared" },
    { value: newSites, label: plural(newSites, "new site", "new sites") },
  ];
  return (
    <div className="flex flex-wrap items-end gap-x-8 gap-y-4 rounded-2xl border border-hairline bg-surface px-5 py-4 shadow-card">
      <div>
        <div className="tnum text-[32px] font-semibold leading-none tracking-tight text-mark">
          {marked}
        </div>
        <div className="mt-1.5 text-xs text-muted">
          {plural(marked, "date changed", "dates changed")}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-x-7 gap-y-3">
        {rest.map((stat) => (
          <div key={stat.label}>
            <div className="tnum text-xl font-medium leading-none text-ink">{stat.value}</div>
            <div className="mt-1.5 text-xs text-muted">{stat.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

const ROW = "grid grid-cols-[minmax(0,1fr)_auto_auto_auto_2.75rem] items-baseline gap-x-3";

function ChangeRow({ change }: { change: DateChange }) {
  return (
    <div className={`${ROW} px-5 py-[7px] text-sm`}>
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
      <div aria-hidden className="text-faint">→</div>
      <div className="tnum font-medium text-mark">{change.afterText}</div>
      <div className="tnum text-right text-xs text-muted">
        {change.daysMoved === null ? "" : `${change.daysMoved > 0 ? "+" : ""}${change.daysMoved}d`}
      </div>
    </div>
  );
}

/** One site's changes, so a whole-schedule shift reads as a single event. */
function SiteGroup({ changes }: { changes: DateChange[] }) {
  const { storeName, standNumber } = changes[0];
  return (
    <div className="border-t border-hairline pb-1.5 pt-2.5 first:border-t-0">
      <div className="flex items-baseline justify-between gap-3 px-5 pb-0.5">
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
      <Summary
        marked={marked.length}
        sites={bySite.size}
        compared={diff.counts.sitesCompared}
        newSites={diff.newSites.length}
      />

      <Panel title="Dates that moved" note="These are the cells marked red in the output.">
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
          note="Not on last week's file, so nothing is marked — there is no previous date to compare."
        >
          <SiteRows sites={diff.newSites} />
        </Panel>
      ) : null}

      {diff.removedSites.length > 0 ? (
        <Panel title="No longer on the file" note="On last week's file but not this week's.">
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
