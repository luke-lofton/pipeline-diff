"use client";

import type { DateChange, DiffResult, SiteListing } from "@/lib/types";

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

function Stat({ value, label, tone }: { value: number; label: string; tone?: "mark" }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3">
      <div className={`tnum text-2xl font-semibold ${tone === "mark" ? "text-mark" : "text-ink"}`}>
        {value}
      </div>
      <div className="mt-0.5 text-xs leading-tight text-muted">{label}</div>
    </div>
  );
}

function DaysMoved({ days }: { days: number | null }) {
  if (days === null) return <span className="text-faint">—</span>;
  const sign = days > 0 ? "+" : "";
  return (
    <span className="tnum" title={days > 0 ? "Later than last week" : "Earlier than last week"}>
      {sign}
      {days}d
    </span>
  );
}

/** Changes for one site, so a whole-schedule shift reads as one event rather than four. */
function SiteChanges({ storeName, changes }: { storeName: string; changes: DateChange[] }) {
  return (
    <div className="border-t border-line first:border-t-0">
      <div className="flex flex-wrap items-baseline gap-x-2 px-4 pb-1 pt-3">
        <h4 className="text-sm font-semibold text-ink">{storeName}</h4>
        {changes[0].standNumber ? (
          <span className="tnum text-xs text-faint">Stand {changes[0].standNumber}</span>
        ) : null}
      </div>
      <table className="w-full text-sm">
        <tbody>
          {changes.map((change) => (
            <tr key={change.column}>
              <td className="w-[38%] py-1.5 pl-4 pr-2 align-top text-muted">
                {change.columnLabel}
                {change.kind === "scheduled" ? (
                  <> <span className="text-xs text-faint">newly scheduled</span></>
                ) : null}
                {change.kind === "cleared" ? (
                  <> <span className="text-xs text-faint">date removed</span></>
                ) : null}
              </td>
              <td className="tnum w-[20%] py-1.5 pr-2 align-top text-right text-faint line-through">
                {change.beforeText}
              </td>
              <td className="tnum w-[22%] py-1.5 pr-2 align-top text-right font-medium text-mark">
                {change.afterText}
              </td>
              <td className="w-[20%] py-1.5 pr-4 align-top text-right text-xs text-muted">
                <DaysMoved days={change.daysMoved} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SiteList({
  title, note, sites,
}: {
  title: string;
  note: string;
  sites: SiteListing[];
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-surface">
      <header className="border-b border-line px-4 py-3">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <p className="mt-0.5 text-xs text-muted">{note}</p>
      </header>
      <ul>
        {sites.map((site) => (
          <li key={site.key} className="border-t border-line px-4 py-2.5 first:border-t-0">
            <div className="text-sm text-ink">{site.storeName}</div>
            <div className="mt-0.5 text-xs text-muted">
              {[site.address, site.contractStatus, site.developmentStatus]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </li>
        ))}
      </ul>
    </section>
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
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat value={marked.length} label={plural(marked.length, "date changed", "dates changed")} tone="mark" />
        <Stat value={bySite.size} label={plural(bySite.size, "site affected", "sites affected")} />
        <Stat
          value={diff.counts.sitesCompared}
          label={plural(diff.counts.sitesCompared, "site compared", "sites compared")}
        />
        <Stat
          value={diff.newSites.length}
          label={plural(diff.newSites.length, "new site", "new sites")}
        />
      </div>

      <section className="overflow-hidden rounded-2xl border border-line bg-surface">
        <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
          <h3 className="text-sm font-semibold text-ink">Dates that moved</h3>
          <p className="text-xs text-muted">These are the cells marked red in the output.</p>
        </header>
        {marked.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted">
            No key dates changed between these two files.
          </p>
        ) : (
          <div>
            {[...bySite.entries()].map(([key, changes]) => (
              <SiteChanges key={key} storeName={changes[0].storeName} changes={changes} />
            ))}
          </div>
        )}
      </section>

      {notes.length > 0 ? (
        <section className="overflow-hidden rounded-2xl border border-line bg-surface">
          <header className="border-b border-line px-4 py-3">
            <h3 className="text-sm font-semibold text-ink">Build method notes</h3>
            <p className="mt-0.5 text-xs text-muted">
              Not schedule changes, so not marked red. An N/A building drop means a stick build
              rather than modular.
            </p>
          </header>
          {notes.map((change) => (
            <div
              key={`${change.key}-${change.column}`}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 first:border-t-0"
            >
              <span className="text-sm text-ink">{change.storeName}</span>
              <span className="tnum text-xs text-muted">
                {change.columnLabel}: {change.beforeText} → {change.afterText}
              </span>
            </div>
          ))}
        </section>
      ) : null}

      {diff.newSites.length > 0 ? (
        <SiteList
          title={`New ${diff.newSites.length === 1 ? "site" : "sites"}`}
          note="Not on last week's file, so nothing is marked — there is no previous date to compare."
          sites={diff.newSites}
        />
      ) : null}

      {diff.removedSites.length > 0 ? (
        <SiteList
          title={`No longer on the file`}
          note="On last week's file but not this week's."
          sites={diff.removedSites}
        />
      ) : null}

      {diff.newSites.length > 0 && diff.removedSites.length > 0 ? (
        <p className="px-1 text-xs text-faint">
          A store whose name was changed will appear in both lists above.
        </p>
      ) : null}
    </div>
  );
}
