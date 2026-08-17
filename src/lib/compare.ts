import {
  canonicalHeader,
  comparableValue,
  daysBetween,
  displayText,
  isBlank,
  isNotApplicable,
  valueText,
} from "./normalise";
import {
  COL_ADDRESS,
  COL_STAND,
  COL_STORE_NAME,
  PipelineDiffError,
  WATCHED,
  WATCHED_LABELS,
  type CellValue,
  type ChangeKind,
  type DateChange,
  type DiffResult,
  type ParsedSheet,
  type SiteListing,
  type SiteRow,
  type WatchedColumn,
} from "./types";

const COL_CONTRACT_STATUS = "contract status";
const COL_DEV_STATUS = "development status";

/**
 * Classify a difference between last week's and this week's value.
 *
 * Returns null when the values are equivalent.
 */
export function classify(
  column: WatchedColumn,
  before: CellValue,
  after: CellValue,
): { kind: ChangeKind; marked: boolean } | null {
  if (comparableValue(before) === comparableValue(after)) return null;

  // The one deliberate carve-out. In Building Drop, N/A records a stick build rather than a
  // modular drop, so there is no event to have a date. Moving into or out of that state is a
  // build-method note, not a schedule change, and is never marked red. See DECISIONS.md.
  if (column === "building drop" && (isNotApplicable(before) || isNotApplicable(after))) {
    return { kind: "buildMethod", marked: false };
  }

  if (isBlank(before)) return { kind: "scheduled", marked: true };
  if (isBlank(after)) return { kind: "cleared", marked: true };
  return { kind: "moved", marked: true };
}

function listing(row: SiteRow): SiteListing {
  return {
    key: row.key,
    storeName: row.storeName,
    address: row.address,
    standNumber: row.standNumber,
    contractStatus: displayText(row.values.get(COL_CONTRACT_STATUS) ?? ""),
    developmentStatus: displayText(row.values.get(COL_DEV_STATUS) ?? ""),
    rowNumber: row.rowNumber,
  };
}

/**
 * Compare last week's sheet to this week's.
 *
 * Rows are matched on store name. Both obvious alternatives are wrong in ways that produce a
 * plausible but incorrect report — Stand # is blank on a third of rows, and addresses get
 * corrected week to week, which would read as a removal plus a new site and lose the date
 * movement entirely. See DECISIONS.md.
 */
export function compareSheets(previous: ParsedSheet, current: ParsedSheet): DiffResult {
  assertWatchedColumns(previous, "last week's file");
  assertWatchedColumns(current, "this week's file");

  const previousByKey = indexByKey(previous, "last week's file");
  const currentByKey = indexByKey(current, "this week's file");

  const changes: DateChange[] = [];
  const newSites: SiteListing[] = [];
  const sitesWithChanges = new Set<string>();
  let compared = 0;

  for (const row of current.rows) {
    const before = previousByKey.get(row.key);

    // Absent from last week entirely: a genuinely new site. Nothing moved, so nothing is
    // marked; it is reported on the summary sheet instead. A site that was present with blank
    // dates and now has them is NOT this case — it matches by key and flows through as a
    // normal blank -> date change.
    if (!before) {
      newSites.push(listing(row));
      continue;
    }

    compared += 1;

    for (const column of WATCHED) {
      const beforeValue = before.values.get(column) ?? null;
      const afterValue = row.values.get(column) ?? null;
      const verdict = classify(column, beforeValue, afterValue);
      if (!verdict) continue;

      const columnIndex = current.columns.get(column);
      if (columnIndex === undefined) {
        throw new PipelineDiffError(
          `Could not locate the "${WATCHED_LABELS[column]}" column in this week's file.`,
        );
      }

      changes.push({
        key: row.key,
        storeName: row.storeName,
        address: row.address,
        standNumber: row.standNumber,
        rowNumber: row.rowNumber,
        column,
        columnLabel: WATCHED_LABELS[column],
        columnIndex,
        before: beforeValue,
        after: afterValue,
        beforeText: valueText(beforeValue),
        afterText: valueText(afterValue),
        kind: verdict.kind,
        marked: verdict.marked,
        daysMoved:
          beforeValue instanceof Date && afterValue instanceof Date
            ? daysBetween(beforeValue, afterValue)
            : null,
      });

      if (verdict.marked) sitesWithChanges.add(row.key);
    }
  }

  const removedSites = previous.rows
    .filter((row) => !currentByKey.has(row.key))
    .map(listing);

  changes.sort(
    (a, b) => a.rowNumber - b.rowNumber || a.columnIndex - b.columnIndex,
  );

  return {
    changes,
    newSites,
    removedSites,
    counts: {
      marked: changes.filter((c) => c.marked).length,
      buildMethodNotes: changes.filter((c) => c.kind === "buildMethod").length,
      sitesCompared: compared,
      sitesWithChanges: sitesWithChanges.size,
    },
  };
}

/**
 * A duplicate match key means rows cannot be paired reliably, so the run stops. Producing a
 * report that silently compared the wrong two rows would be worse than producing none.
 */
function indexByKey(sheet: ParsedSheet, label: string): Map<string, SiteRow> {
  const byKey = new Map<string, SiteRow>();
  const duplicates = new Map<string, number[]>();

  for (const row of sheet.rows) {
    const existing = byKey.get(row.key);
    if (existing) {
      const rows = duplicates.get(row.key) ?? [existing.rowNumber];
      rows.push(row.rowNumber);
      duplicates.set(row.key, rows);
      continue;
    }
    byKey.set(row.key, row);
  }

  if (duplicates.size > 0) {
    const detail = [...duplicates.entries()]
      .map(([key, rows]) => `“${key}” on rows ${rows.join(", ")}`)
      .join("; ");
    throw new PipelineDiffError(
      `${label} has more than one row for the same store name, so rows cannot be matched.`,
      detail,
    );
  }

  return byKey;
}

function assertWatchedColumns(sheet: ParsedSheet, label: string): void {
  const missing = WATCHED.filter((column) => !sheet.columns.has(column));
  if (missing.length > 0) {
    throw new PipelineDiffError(
      `${label} is missing ${missing.length === 1 ? "a required column" : "required columns"}.`,
      `Could not find: ${missing.map((column) => WATCHED_LABELS[column]).join(", ")}.`,
    );
  }
  for (const required of [COL_STORE_NAME, COL_ADDRESS]) {
    if (!sheet.columns.has(required)) {
      throw new PipelineDiffError(
        `${label} is missing the ${required === COL_STORE_NAME ? "Store Name" : "Address"} column.`,
      );
    }
  }
}

export { canonicalHeader, COL_ADDRESS, COL_STAND, COL_STORE_NAME };
