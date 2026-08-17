import type ExcelJS from "exceljs";
import { valueText } from "./normalise";
import { WATCHED_LABELS, type DiffResult } from "./types";

export const RED = "FFFF0000";
export const CHANGES_SHEET = "Changes";

/**
 * Apply red font to one cell without disturbing any other cell.
 *
 * This is the single most important function in the app. In xlsx, cells share style records,
 * and ExcelJS exposes that sharing directly: `cell.font = { ...cell.font, color }` mutates the
 * shared record in place, so every other cell using the same style changes too. Measured on
 * the real report: marking 3 cells turned 943 cells red. The output looked plausible and was
 * badly wrong.
 *
 * Assigning a fresh object to `cell.style` replaces the reference instead of mutating it.
 * Verified at 0 unintended changes, with value, number format and typeface intact.
 *
 * Do not "simplify" this to `cell.font = ...`. See DECISIONS.md and the
 * "marks exactly N cells" check in scripts/verify.ts.
 */
export function markCellRed(cell: ExcelJS.Cell): void {
  cell.style = {
    ...cell.style,
    font: { ...cell.font, color: { argb: RED } },
  };
}

/**
 * Write the marks into this week's workbook and append the review sheet.
 *
 * The report sheet itself is left otherwise untouched — it is what goes out — so new sites,
 * removed sites and build-method notes are reported on the added sheet rather than in place.
 */
export function applyDiff(
  workbook: ExcelJS.Workbook,
  sheet: ExcelJS.Worksheet,
  diff: DiffResult,
  meta: { previousName: string; currentName: string },
): void {
  for (const change of diff.changes) {
    if (!change.marked) continue;
    markCellRed(sheet.getCell(change.rowNumber, change.columnIndex));
  }
  addChangesSheet(workbook, diff, meta);
}

function addChangesSheet(
  workbook: ExcelJS.Workbook,
  diff: DiffResult,
  meta: { previousName: string; currentName: string },
): void {
  // Re-running on a workbook that already carries the sheet should replace it, not stack up.
  const existing = workbook.getWorksheet(CHANGES_SHEET);
  if (existing) workbook.removeWorksheet(existing.id);

  const sheet = workbook.addWorksheet(CHANGES_SHEET);
  sheet.columns = [
    { key: "stand", width: 10 },
    { key: "site", width: 34 },
    { key: "field", width: 20 },
    { key: "before", width: 13 },
    { key: "after", width: 13 },
    { key: "days", width: 12 },
    { key: "note", width: 46 },
  ];

  const title = (text: string) => {
    const row = sheet.addRow([text]);
    row.getCell(1).style = { font: { bold: true, size: 12 } };
    return row;
  };
  const heading = (cells: string[]) => {
    const row = sheet.addRow(cells);
    row.eachCell((cell) => {
      cell.style = {
        font: { bold: true },
        border: { bottom: { style: "thin" } },
      };
    });
    return row;
  };

  title("Pipeline date changes");
  sheet.addRow([`Last week: ${meta.previousName}`]);
  sheet.addRow([`This week: ${meta.currentName}`]);
  sheet.addRow([
    `${diff.counts.marked} date ${diff.counts.marked === 1 ? "change" : "changes"} marked in red across ${diff.counts.sitesWithChanges} ${diff.counts.sitesWithChanges === 1 ? "site" : "sites"}; ${diff.counts.sitesCompared} sites compared.`,
  ]);
  sheet.addRow([]);

  const marked = diff.changes.filter((change) => change.marked);
  heading(["Stand #", "Site", "Date", "Last week", "This week", "Days moved", ""]);
  if (marked.length === 0) {
    sheet.addRow(["", "No key dates changed this week.", "", "", "", "", ""]);
  }
  for (const change of marked) {
    const row = sheet.addRow([
      change.standNumber,
      change.storeName,
      change.columnLabel,
      change.beforeText,
      change.afterText,
      change.daysMoved === null ? "" : change.daysMoved,
      change.kind === "scheduled"
        ? "Newly scheduled"
        : change.kind === "cleared"
          ? "Date removed"
          : "",
    ]);
    // Match the report's convention so the review sheet reads the same way as the marks.
    for (const col of [4, 5, 6]) {
      row.getCell(col).style = {
        ...row.getCell(col).style,
        font: { color: { argb: RED } },
      };
    }
  }

  const notes = diff.changes.filter((change) => change.kind === "buildMethod");
  if (notes.length > 0) {
    sheet.addRow([]);
    title("Build method notes (not schedule changes, not marked)");
    heading(["Stand #", "Site", "Date", "Last week", "This week", "", "Note"]);
    for (const change of notes) {
      sheet.addRow([
        change.standNumber,
        change.storeName,
        change.columnLabel,
        change.beforeText,
        change.afterText,
        "",
        change.afterText.toLowerCase() === "n/a"
          ? "Stick build rather than modular — no building drop"
          : "Building drop now scheduled",
      ]);
    }
  }

  if (diff.newSites.length > 0) {
    sheet.addRow([]);
    title("New sites (not on last week's file)");
    heading(["Stand #", "Site", "Address", "Contract status", "Development status", "", ""]);
    for (const site of diff.newSites) {
      sheet.addRow([
        site.standNumber,
        site.storeName,
        site.address,
        site.contractStatus,
        site.developmentStatus,
        "",
        "",
      ]);
    }
  }

  if (diff.removedSites.length > 0) {
    sheet.addRow([]);
    title("Sites no longer on the file");
    heading(["Stand #", "Site", "Address", "Contract status", "Development status", "", ""]);
    for (const site of diff.removedSites) {
      sheet.addRow([
        site.standNumber,
        site.storeName,
        site.address,
        site.contractStatus,
        site.developmentStatus,
        "",
        "",
      ]);
    }
  }

  sheet.addRow([]);
  const footer = sheet.addRow([
    "A store whose name changed will appear as both a removed site and a new site.",
  ]);
  footer.getCell(1).style = { font: { italic: true, size: 9 } };
}

/** Output filename, carrying both weeks so repeated runs never collide. */
export function outputFilename(previousName: string, currentName: string): string {
  const stamp = (name: string) => {
    const match = name.match(/(\d{1,2}[.\-/]\d{1,2}[.\-/]\d{2,4})/);
    return match ? match[1].replace(/[\-/]/g, ".") : null;
  };
  const from = stamp(previousName);
  const to = stamp(currentName);
  const base = currentName.replace(/\.xlsx?$/i, "");
  if (from && to) return `${base} - changes vs ${from}.xlsx`;
  return `${base} - changes.xlsx`;
}

export { WATCHED_LABELS, valueText };
