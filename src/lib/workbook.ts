import ExcelJS from "exceljs";
import { canonicalHeader, displayText, siteKey } from "./normalise";
import {
  COL_ADDRESS,
  COL_STAND,
  COL_STORE_NAME,
  PipelineDiffError,
  WATCHED,
  type CellValue,
  type ParsedSheet,
  type SiteRow,
} from "./types";

const PREFERRED_SHEET = "summary table";
const HEADER_SEARCH_DEPTH = 12;

/**
 * Flatten the shapes ExcelJS can hand back into a plain value.
 *
 * Cells in this workbook are dates, text and blanks, but rich text and formula results are
 * cheap to tolerate and would otherwise stringify to "[object Object]" and compare unequal
 * every week.
 */
export function readCell(raw: ExcelJS.CellValue): CellValue {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date) return raw;
  if (typeof raw === "string" || typeof raw === "number") return raw;
  if (typeof raw === "boolean") return String(raw);
  if (typeof raw === "object") {
    if ("richText" in raw && Array.isArray(raw.richText)) {
      return raw.richText.map((part) => part.text ?? "").join("");
    }
    if ("result" in raw) return readCell(raw.result as ExcelJS.CellValue);
    if ("text" in raw) return String(raw.text ?? "");
    if ("error" in raw) return String(raw.error ?? "");
  }
  return String(raw);
}

/**
 * Locate the header row.
 *
 * Row 1 of the real report is banner grouping ("Site Characteristics", "Key Dates") and row 2
 * carries the actual headers, but the row is detected rather than hardcoded so a file with an
 * extra title row above still resolves.
 */
function findHeaderRow(sheet: ExcelJS.Worksheet): {
  rowNumber: number;
  columns: Map<string, number>;
} {
  let best: { rowNumber: number; columns: Map<string, number>; score: number } | null = null;
  const depth = Math.min(sheet.rowCount || HEADER_SEARCH_DEPTH, HEADER_SEARCH_DEPTH);

  for (let rowNumber = 1; rowNumber <= depth; rowNumber += 1) {
    const columns = new Map<string, number>();
    const width = Math.max(sheet.columnCount, 1);

    for (let col = 1; col <= width; col += 1) {
      const header = canonicalHeader(readCell(sheet.getCell(rowNumber, col).value));
      // First occurrence wins: merged banner cells above can repeat a label across columns.
      if (header && !columns.has(header)) columns.set(header, col);
    }

    const score =
      WATCHED.filter((column) => columns.has(column)).length +
      (columns.has(COL_STORE_NAME) ? 1 : 0) +
      (columns.has(COL_ADDRESS) ? 1 : 0);

    if (!best || score > best.score) best = { rowNumber, columns, score };
  }

  if (!best || best.score === 0) {
    throw new PipelineDiffError(
      "Could not find a header row in this file.",
      `Looked at the first ${depth} rows of the “${sheet.name}” sheet for columns like Store Name and Opening Date.`,
    );
  }

  return { rowNumber: best.rowNumber, columns: best.columns };
}

function pickSheet(workbook: ExcelJS.Workbook): ExcelJS.Worksheet {
  const preferred = workbook.worksheets.find(
    (sheet) => canonicalHeader(sheet.name) === PREFERRED_SHEET,
  );
  if (preferred) return preferred;

  // Fall back to the widest sheet with actual content rather than sheet order, so a stray
  // empty leading sheet cannot be picked.
  const candidates = workbook.worksheets
    .filter((sheet) => sheet.rowCount > 1)
    .sort((a, b) => b.rowCount * b.columnCount - a.rowCount * a.columnCount);

  if (candidates.length === 0) {
    throw new PipelineDiffError("This file has no sheet with any data in it.");
  }
  return candidates[0];
}

/** True when every cell across the sheet's width is empty. */
function isBlankRow(sheet: ExcelJS.Worksheet, rowNumber: number, width: number): boolean {
  for (let col = 1; col <= width; col += 1) {
    const value = readCell(sheet.getCell(rowNumber, col).value);
    if (value instanceof Date) return false;
    if (value !== null && String(value).trim() !== "") return false;
  }
  return true;
}

export function parseSheet(sheet: ExcelJS.Worksheet): ParsedSheet {
  const { rowNumber: headerRowNumber, columns } = findHeaderRow(sheet);
  const width = Math.max(sheet.columnCount, 1);
  const rows: SiteRow[] = [];

  const storeCol = columns.get(COL_STORE_NAME);
  const addressCol = columns.get(COL_ADDRESS);
  const standCol = columns.get(COL_STAND);

  for (let rowNumber = headerRowNumber + 1; rowNumber <= sheet.rowCount; rowNumber += 1) {
    if (isBlankRow(sheet, rowNumber, width)) continue;

    const storeNameRaw = storeCol ? readCell(sheet.getCell(rowNumber, storeCol).value) : null;
    const key = siteKey(storeNameRaw);

    // A row with content but no store name cannot be matched to anything. Skipping it
    // silently would drop a site from the comparison, so it stops the run.
    if (!key) {
      throw new PipelineDiffError(
        `Row ${rowNumber} has data but no store name, so it cannot be matched between weeks.`,
        `Sheet “${sheet.name}”. Either fill in the store name or clear the row.`,
      );
    }

    const values = new Map<string, CellValue>();
    for (const [header, col] of columns) {
      values.set(header, readCell(sheet.getCell(rowNumber, col).value));
    }

    rows.push({
      key,
      rowNumber,
      storeName: displayText(storeNameRaw),
      address: addressCol
        ? displayText(readCell(sheet.getCell(rowNumber, addressCol).value))
        : "",
      standNumber: standCol
        ? displayText(readCell(sheet.getCell(rowNumber, standCol).value))
        : "",
      values,
    });
  }

  if (rows.length === 0) {
    throw new PipelineDiffError(
      "No site rows were found in this file.",
      `Found headers on row ${headerRowNumber} of “${sheet.name}” but no data beneath them.`,
    );
  }

  return { rows, columns, headerRowNumber, sheetName: sheet.name };
}

export async function loadWorkbook(
  data: ArrayBuffer | Buffer,
): Promise<{ workbook: ExcelJS.Workbook; sheet: ExcelJS.Worksheet; parsed: ParsedSheet }> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(data as ArrayBuffer);
  } catch (cause) {
    throw new PipelineDiffError(
      "That file could not be read as an Excel workbook.",
      cause instanceof Error ? cause.message : undefined,
    );
  }
  const sheet = pickSheet(workbook);
  return { workbook, sheet, parsed: parseSheet(sheet) };
}
