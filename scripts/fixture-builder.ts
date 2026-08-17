import ExcelJS from "exceljs";

/**
 * Synthetic workbooks shaped like the real weekly report.
 *
 * The real files are work data and are never committed, so every rule is covered by a fixture
 * built here instead. These are also better tests than the real pair: each isolates one rule,
 * where the real files mix all of them at once. See DECISIONS.md.
 */

export type Slot = Date | string | null;

/** UTC calendar date, matching the frame ExcelJS reads Excel serials into. */
export function d(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

export interface SiteSpec {
  stand?: string;
  name: string;
  address: string;
  market?: string;
  contractStatus?: string;
  devStatus?: string;
  entity?: string;
  contractExec?: Slot;
  permitSubmit?: Slot;
  permitsReceived?: Slot;
  constStart?: Slot;
  buildingDrop?: Slot;
  turnover?: Slot;
  opening?: Slot;
  tco?: Slot;
  cofo?: Slot;
  actionItems?: string;
  /** Emit a fully blank row after this site, to prove blank rows are skipped. */
  blankRowAfter?: boolean;
  /**
   * Hide this row, mimicking the real report's active filter on Development Status. Archived
   * stores are filtered out of what goes to corporate, so hidden rows must stay hidden.
   */
  hidden?: boolean;
}

const FULL_COLUMNS = [
  "Stand #",
  "Pin #",
  "Store Name\n(Municipality)",
  "Address",
  "Market",
  "Contract Status",
  "Development Status",
  "Entity",
  "Contract Execution Date",
  "Initial Permit Submittal Date",
  "All Permits Received",
  "Const. Start",
  "Building Drop",
  "Project Turnover",
  "Opening Date",
  "TCO\nReceived",
  "C of O \nReceived",
  "Action Items",
] as const;

/** The trimmed variant that circulates for a different audience: no Entity, no TCO/C of O. */
const TRIMMED_COLUMNS = FULL_COLUMNS.filter(
  (header) => !["Entity", "TCO\nReceived", "C of O \nReceived"].includes(header),
);

type Variant = "full" | "trimmed";

function indexOfHeader(headers: readonly string[], header: string): number {
  return headers.indexOf(header);
}

function cellsFor(site: SiteSpec, headers: readonly string[]): Slot[] {
  const byHeader: Record<string, Slot> = {
    "Stand #": site.stand ?? null,
    "Pin #": "-",
    "Store Name\n(Municipality)": site.name,
    Address: site.address,
    Market: site.market ?? "IL",
    "Contract Status": site.contractStatus ?? "Signed Lease",
    "Development Status": site.devStatus ?? "Entitlement",
    Entity: site.entity ?? "Who Brew IL I LLC",
    "Contract Execution Date": site.contractExec ?? null,
    "Initial Permit Submittal Date": site.permitSubmit ?? null,
    "All Permits Received": site.permitsReceived ?? null,
    "Const. Start": site.constStart ?? null,
    "Building Drop": site.buildingDrop ?? null,
    "Project Turnover": site.turnover ?? null,
    "Opening Date": site.opening ?? null,
    "TCO\nReceived": site.tco ?? null,
    "C of O \nReceived": site.cofo ?? null,
    "Action Items": site.actionItems ?? null,
  };
  return headers.map((header) => byHeader[header] ?? null);
}

export interface BuildOptions {
  variant?: Variant;
  sheetName?: string;
  /** Insert a leading title row, so header detection is exercised rather than assumed. */
  extraTitleRow?: boolean;
}

export async function buildWorkbookBuffer(
  sites: SiteSpec[],
  options: BuildOptions = {},
): Promise<Buffer> {
  const { variant = "full", sheetName = "Summary Table", extraTitleRow = false } = options;
  const headers: readonly string[] = variant === "full" ? FULL_COLUMNS : TRIMMED_COLUMNS;

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);

  if (extraTitleRow) sheet.addRow(["Who Brew Pipeline"]);

  // Banner row, mirroring the real file's merged grouping above the real headers.
  const banner = new Array(headers.length).fill(null);
  banner[0] = "Site Characteristics";
  banner[indexOfHeader(headers, "Contract Execution Date")] = "Key Dates";
  sheet.addRow(banner);
  const bannerRow = sheet.rowCount;
  sheet.mergeCells(bannerRow, 1, bannerRow, 6);

  const headerRow = sheet.addRow([...headers]);
  headerRow.eachCell((cell) => {
    cell.style = { font: { bold: true, underline: true }, alignment: { wrapText: true } };
  });

  const dateColumns = new Set(
    [
      "Contract Execution Date",
      "Initial Permit Submittal Date",
      "All Permits Received",
      "Const. Start",
      "Building Drop",
      "Project Turnover",
      "Opening Date",
      "TCO\nReceived",
      "C of O \nReceived",
    ]
      .map((header) => indexOfHeader(headers, header) + 1)
      .filter((index) => index > 0),
  );

  for (const site of sites) {
    const row = sheet.addRow(cellsFor(site, headers));
    // Uniform number format across every date cell is what makes them share a style record on
    // re-read — which is exactly the condition that made the naive marking approach bleed.
    for (const index of dateColumns) {
      row.getCell(index).style = { ...row.getCell(index).style, numFmt: "mm-dd-yy" };
    }
    if (site.hidden) row.hidden = true;
    if (site.blankRowAfter) sheet.addRow([]);
  }

  sheet.views = [{ state: "frozen", ySplit: headerRow.number }];
  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}
