/** A cell value as it comes out of the workbook, before any comparison. */
export type CellValue = Date | string | number | null;

/** The four columns the report is actually about. Canonical (normalised) header keys. */
export const WATCHED = [
  "const start",
  "building drop",
  "project turnover",
  "opening date",
] as const;

export type WatchedColumn = (typeof WATCHED)[number];

/** Human-facing labels, in report order. */
export const WATCHED_LABELS: Record<WatchedColumn, string> = {
  "const start": "Const. Start",
  "building drop": "Building Drop",
  "project turnover": "Project Turnover",
  "opening date": "Opening Date",
};

/** Canonical keys for the identity columns. */
export const COL_STORE_NAME = "store name municipality";
export const COL_ADDRESS = "address";
export const COL_STAND = "stand";

/** One site's row, keyed by canonical header. */
export interface SiteRow {
  /** Match key: normalised store name. See DECISIONS.md for why this and not Stand #. */
  key: string;
  /** 1-based row number in the source sheet, needed to write marks back. */
  rowNumber: number;
  storeName: string;
  address: string;
  standNumber: string;
  values: Map<string, CellValue>;
}

export interface ParsedSheet {
  rows: SiteRow[];
  /** canonical header -> 1-based column index */
  columns: Map<string, number>;
  headerRowNumber: number;
  sheetName: string;
}

/**
 * Why a watched value differs between the two weeks.
 *
 * `buildMethod` is the one deliberate carve-out: in Building Drop, N/A means the store is a
 * stick build rather than modular, so there is no building-drop event to have a date. It is a
 * note, not a schedule slip, and is never marked red. See DECISIONS.md.
 */
export type ChangeKind = "moved" | "scheduled" | "cleared" | "buildMethod";

export interface DateChange {
  key: string;
  storeName: string;
  address: string;
  standNumber: string;
  rowNumber: number;
  column: WatchedColumn;
  columnLabel: string;
  /** 1-based column index in this week's sheet, for writing the mark. */
  columnIndex: number;
  before: CellValue;
  after: CellValue;
  beforeText: string;
  afterText: string;
  kind: ChangeKind;
  /** Whether this gets red font. False for `buildMethod`. */
  marked: boolean;
  /** Days moved, when both sides are real dates. */
  daysMoved: number | null;
}

export interface SiteListing {
  key: string;
  storeName: string;
  address: string;
  standNumber: string;
  contractStatus: string;
  developmentStatus: string;
  rowNumber: number;
}

export interface DiffResult {
  /** Every watched-column difference, including unmarked build-method notes. */
  changes: DateChange[];
  /** Sites in this week only. Not marked red — nothing moved. */
  newSites: SiteListing[];
  /** Sites in last week only. */
  removedSites: SiteListing[];
  counts: {
    marked: number;
    buildMethodNotes: number;
    sitesCompared: number;
    sitesWithChanges: number;
  };
}

/** A problem that must stop the run rather than produce a plausible-but-wrong report. */
export class PipelineDiffError extends Error {
  constructor(
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = "PipelineDiffError";
  }
}
