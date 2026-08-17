import { compareSheets } from "./compare";
import { applyDiff, outputFilename } from "./mark";
import { applyFilterState, extractFilterState } from "./preserve-filter";
import { loadWorkbook } from "./workbook";
import { PipelineDiffError, type DiffResult } from "./types";

export interface ComparisonOutcome {
  diff: DiffResult;
  filename: string;
  /** Builds the marked workbook. Deferred so nothing is generated unless it is wanted. */
  toBlob: () => Promise<Blob>;
}

/**
 * Read both workbooks, compare them, and prepare the marked output.
 *
 * Runs entirely in the browser; neither file is uploaded anywhere. See DECISIONS.md.
 */
export async function runComparison(
  previousFile: File,
  currentFile: File,
): Promise<ComparisonOutcome> {
  const [previousBuffer, currentBuffer] = await Promise.all([
    previousFile.arrayBuffer(),
    currentFile.arrayBuffer(),
  ]);

  const previous = await withContext("last week's file", () => loadWorkbook(previousBuffer));
  const current = await withContext("this week's file", () => loadWorkbook(currentBuffer));

  const diff = compareSheets(previous.parsed, current.parsed);

  return {
    diff,
    filename: outputFilename(previousFile.name, currentFile.name),
    toBlob: async () => {
      applyDiff(current.workbook, current.sheet, diff, {
        previousName: previousFile.name,
        currentName: currentFile.name,
      });
      const written = await current.workbook.xlsx.writeBuffer();

      // ExcelJS has no API for filter criteria, so they are copied across at the XML level.
      // Best-effort: if the source has no applied filter, or anything looks unexpected, the
      // untouched output is used. See preserve-filter.ts.
      const filter = extractFilterState(currentBuffer, current.sheet.name);
      const bytes = filter
        ? applyFilterState(written, current.sheet.name, filter)
        : new Uint8Array(written as ArrayBuffer);

      // Copy into a plain ArrayBuffer: fflate's view may sit on a larger backing buffer.
      const data = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(data).set(bytes);

      return new Blob([data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
    },
  };
}

/** Make it obvious which of the two files a parsing error came from. */
async function withContext<T>(label: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof PipelineDiffError) {
      throw new PipelineDiffError(`${label}: ${error.message}`, error.detail);
    }
    throw error;
  }
}

/**
 * Pull the week date out of a filename like "Who Brew Pipeline 8.14.2026 - With Open....xlsx",
 * so the app can tell when the two files look dropped in the wrong order.
 */
export function weekFromFilename(name: string): Date | null {
  const match = name.match(/(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2,4})/);
  if (!match) return null;
  const [, month, day, yearRaw] = match;
  const year = Number(yearRaw.length <= 2 ? `20${yearRaw}` : yearRaw);
  const date = new Date(Date.UTC(year, Number(month) - 1, Number(day)));
  if (Number.isNaN(date.getTime())) return null;
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 31) return null;
  return date;
}

export function formatWeek(date: Date): string {
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
