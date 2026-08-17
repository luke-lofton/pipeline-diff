import type { CellValue } from "./types";

/**
 * Canonical form of a header cell.
 *
 * The weekly report circulates in two variants (full, and trimmed for a different audience),
 * so columns are resolved by name rather than position. Normalising away punctuation, case,
 * and the embedded newlines used for wrapping means "Const. Start", "const start" and
 * "C of O \nReceived" all resolve, and a header that gains or loses a period still matches.
 */
export function canonicalHeader(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Match key for a site row.
 *
 * Store names wrap across lines and sometimes carry stray double spaces
 * ("North Versailes, PA \n(Lincoln Hwy)"), so whitespace is collapsed before comparing.
 * Punctuation is kept — it distinguishes municipalities — but case is not.
 */
export function siteKey(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Display form: collapse the wrapping newlines but keep case and punctuation. */
export function displayText(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True for a cell that carries no information. */
export function isBlank(v: CellValue): boolean {
  if (v === null || v === undefined) return true;
  if (v instanceof Date) return false;
  return String(v).trim() === "";
}

/** True when a cell is the literal "N/A" marker. */
export function isNotApplicable(v: CellValue): boolean {
  if (v === null || v === undefined || v instanceof Date) return false;
  return String(v).trim().toLowerCase() === "n/a";
}

/**
 * Comparable form of a watched cell.
 *
 * Dates are reduced to a calendar day: ExcelJS hands back UTC-midnight Dates for Excel date
 * serials, and the time component is never meaningful in this report. Everything else is
 * compared as trimmed, case-folded text so "N/A" and "n/a" are the same value.
 */
export function comparableValue(v: CellValue): string {
  if (isBlank(v)) return "";
  if (v instanceof Date) return isoDay(v);
  if (typeof v === "number") return String(v);
  return String(v).trim().toLowerCase();
}

/** Calendar day of a Date, in the UTC frame ExcelJS reads serials into. */
export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** How a watched value is shown in the change list and on the summary sheet. */
export function valueText(v: CellValue): string {
  if (isBlank(v)) return "(blank)";
  if (v instanceof Date) {
    const iso = isoDay(v);
    const [y, m, day] = iso.split("-");
    return `${m}-${day}-${y.slice(2)}`;
  }
  return displayText(v);
}

/** Whole days between two dates, positive when the date moved later. */
export function daysBetween(before: Date, after: Date): number {
  const a = Date.UTC(before.getUTCFullYear(), before.getUTCMonth(), before.getUTCDate());
  const b = Date.UTC(after.getUTCFullYear(), after.getUTCMonth(), after.getUTCDate());
  return Math.round((b - a) / 86_400_000);
}
