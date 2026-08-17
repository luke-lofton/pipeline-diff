import ExcelJS from "exceljs";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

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
  /**
   * Write a real applied filter on Development Status, listing the values kept visible —
   * mirroring the live report, which filters `Open (Archive)` stores out.
   */
  appliedFilter?: string[];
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
  const buffer = Buffer.from(out);

  return options.appliedFilter
    ? injectAppliedFilter(buffer, headerRow.number, sheet.rowCount, options.appliedFilter)
    : buffer;
}

/**
 * Hand-write an applied autofilter into a fixture.
 *
 * ExcelJS cannot express filter criteria, so the markup is written literally here — deliberately
 * NOT by reusing the app's own preserve-filter code, so the round-trip check is testing the app
 * rather than agreeing with itself. It mirrors what real Excel emits, including a namespaced
 * `xr:uid` attribute whose prefix is declared only on the source root: copying that across
 * verbatim would produce a workbook Excel offers to repair, so the app has to drop it.
 */
function injectAppliedFilter(
  buffer: Buffer,
  headerRowNumber: number,
  lastRow: number,
  criteria: string[],
): Buffer {
  const files = unzipSync(new Uint8Array(buffer));
  const path = "xl/worksheets/sheet1.xml";
  let xml = strFromU8(files[path]);

  const filters = criteria.map((value) => `<filter val="${value}"/>`).join("");
  const autoFilter =
    `<autoFilter ref="A${headerRowNumber}:R${lastRow}" xr:uid="{00000000-0009-0000-0000-000000000000}">` +
    `<filterColumn colId="6"><filters>${filters}</filters></filterColumn>` +
    `</autoFilter>`;

  const existing = /<autoFilter\b[^>]*(?:\/>|>[\s\S]*?<\/autoFilter>)/.exec(xml);
  if (existing) xml = xml.replace(existing[0], autoFilter);
  else xml = xml.replace("</sheetData>", `</sheetData>${autoFilter}`);

  const root = /<worksheet\b[^>]*>/.exec(xml)!;
  // Declare the prefix on the root, exactly as Excel does, so the fixture itself is valid.
  const rootWithNs = root[0].includes("xmlns:xr=")
    ? root[0]
    : root[0].replace(
        /^<worksheet\b/,
        '<worksheet xmlns:xr="http://schemas.microsoft.com/office/spreadsheetml/2014/revision"',
      );
  xml = xml.replace(root[0], `${rootWithNs}<sheetPr filterMode="1"/>`);

  files[path] = strToU8(xml);

  // Real Excel also writes a sheet-scoped, hidden `_xlnm._FilterDatabase` name alongside an
  // applied filter. ExcelJS carries the name across but drops both attributes, so the fixture
  // needs it for that repair path to be exercised at all.
  const workbookPath = "xl/workbook.xml";
  const workbookXml = strFromU8(files[workbookPath]);
  if (!workbookXml.includes("_xlnm._FilterDatabase")) {
    const definedNames =
      `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">` +
      `'Summary Table'!$A$${headerRowNumber}:$R$${lastRow}</definedName></definedNames>`;
    files[workbookPath] = strToU8(
      workbookXml.replace("</sheets>", `</sheets>${definedNames}`),
    );
  }

  return Buffer.from(zipSync(files, { level: 6 }));
}
