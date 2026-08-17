import ExcelJS from "exceljs";
import { strFromU8, unzipSync } from "fflate";
import { compareSheets } from "../src/lib/compare";
import { applyFilterState, extractFilterState } from "../src/lib/preserve-filter";
import { applyDiff, CHANGES_SHEET, markCellRed, outputFilename, RED } from "../src/lib/mark";
import { loadWorkbook, parseSheet } from "../src/lib/workbook";
import { PipelineDiffError, WATCHED_LABELS, type DiffResult } from "../src/lib/types";
import { buildWorkbookBuffer, d, type SiteSpec } from "./fixture-builder";

let passed = 0;
const failures: string[] = [];

function check(name: string, condition: boolean, detail?: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failures.push(detail ? `${name}\n         ${detail}` : name);
    console.log(`  FAIL ${name}${detail ? `\n         ${detail}` : ""}`);
  }
}

function eq(name: string, actual: unknown, expected: unknown): void {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  check(name, a === b, a === b ? undefined : `expected ${b}, got ${a}`);
}

function section(title: string): void {
  console.log(`\n${title}`);
}

/** Canonical, key-order-insensitive serialisation, for fidelity comparisons. */
const canon = (value: unknown): unknown => {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return `D:${value.toISOString()}`;
  if (Array.isArray(value)) return value.map(canon);
  if (typeof value === "object") {
    return Object.keys(value as object)
      .sort()
      .reduce<Record<string, unknown>>((out, key) => {
        out[key] = canon((value as Record<string, unknown>)[key]);
        return out;
      }, {});
  }
  return value;
};
const sig = (value: unknown) => JSON.stringify(canon(value));

const STYLE_PROPS = ["value", "numFmt", "font", "fill", "border", "alignment"] as const;

function cellSignature(cell: ExcelJS.Cell): string {
  return STYLE_PROPS.map((prop) => `${prop}=${sig(cell[prop])}`).join("|");
}

async function diffOf(
  previous: SiteSpec[],
  current: SiteSpec[],
  options?: { previousVariant?: "full" | "trimmed"; currentVariant?: "full" | "trimmed" },
): Promise<DiffResult> {
  const a = await loadWorkbook(
    await buildWorkbookBuffer(previous, { variant: options?.previousVariant ?? "full" }),
  );
  const b = await loadWorkbook(
    await buildWorkbookBuffer(current, { variant: options?.currentVariant ?? "full" }),
  );
  return compareSheets(a.parsed, b.parsed);
}

const base: SiteSpec = {
  stand: "100",
  name: "Steady, IL\n(Main St)",
  address: "1 Main St",
  constStart: d(2026, 9, 1),
  buildingDrop: d(2026, 9, 22),
  turnover: d(2026, 12, 1),
  opening: d(2026, 12, 20),
};

async function main() {
  // ---------------------------------------------------------------- comparison rules
  section("Comparison rules");

  {
    const diff = await diffOf([base], [base]);
    eq("an unchanged site produces no changes", diff.changes.length, 0);
    eq("  and is counted as compared", diff.counts.sitesCompared, 1);
  }

  {
    const diff = await diffOf(
      [base],
      [{ ...base, constStart: d(2026, 9, 8), opening: d(2026, 12, 27) }],
    );
    eq("a moved date is marked", diff.counts.marked, 2);
    eq("  both changes are 'moved'", [...new Set(diff.changes.map((c) => c.kind))], ["moved"]);
    eq("  days moved is reported", diff.changes.map((c) => c.daysMoved), [7, 7]);
    eq(
      "  changes are ordered by column",
      diff.changes.map((c) => c.columnLabel),
      ["Const. Start", "Opening Date"],
    );
  }

  {
    // Present last week with blank dates, now scheduled. The case most easily got wrong:
    // this is a change, not a new site.
    const previous: SiteSpec = { stand: "", name: "Later, PA\n(Second St)", address: "40 Second St" };
    const current: SiteSpec = {
      ...previous,
      constStart: d(2027, 4, 12),
      buildingDrop: d(2027, 5, 4),
      turnover: d(2027, 7, 16),
      opening: d(2027, 8, 9),
    };
    const diff = await diffOf([previous], [current]);
    eq("blank -> date is marked (newly scheduled)", diff.counts.marked, 4);
    eq("  and is not reported as a new site", diff.newSites.length, 0);
    eq("  kind is 'scheduled'", [...new Set(diff.changes.map((c) => c.kind))], ["scheduled"]);
  }

  {
    const diff = await diffOf([base], [{ ...base, opening: null }]);
    eq("date -> blank is marked (cleared)", diff.counts.marked, 1);
    eq("  kind is 'cleared'", diff.changes[0].kind, "cleared");
  }

  {
    const diff = await diffOf([base], [{ ...base, buildingDrop: "N/A" }]);
    eq("Building Drop -> N/A is NOT marked", diff.counts.marked, 0);
    eq("  but is reported as a build-method note", diff.counts.buildMethodNotes, 1);
    eq("  kind is 'buildMethod'", diff.changes[0].kind, "buildMethod");
  }

  {
    const diff = await diffOf([{ ...base, buildingDrop: "N/A" }], [base]);
    eq("Building Drop N/A -> date is NOT marked", diff.counts.marked, 0);
    eq("  but is reported as a note", diff.counts.buildMethodNotes, 1);
  }

  {
    const diff = await diffOf(
      [{ ...base, buildingDrop: null }],
      [{ ...base, buildingDrop: "N/A" }],
    );
    eq("Building Drop blank -> N/A is NOT marked", diff.counts.marked, 0);
    eq("  and is a note", diff.counts.buildMethodNotes, 1);
  }

  {
    // N/A anywhere else is not carved out — only Building Drop earns the exception.
    const diff = await diffOf([base], [{ ...base, opening: "N/A" }]);
    eq("Opening Date -> N/A IS marked", diff.counts.marked, 1);
    eq("  and is not a build-method note", diff.counts.buildMethodNotes, 0);
  }

  {
    const other: SiteSpec = { ...base, name: "Fresh, PA\n(New Rd)", address: "9 New Rd", stand: "200" };
    const diff = await diffOf([base], [base, other]);
    eq("a site absent last week is a new site", diff.newSites.length, 1);
    eq("  it is not marked", diff.counts.marked, 0);
    eq("  its name is reported", diff.newSites[0].storeName, "Fresh, PA (New Rd)");
  }

  {
    const gone: SiteSpec = { ...base, name: "Gone, IL\n(Old Rd)", address: "8 Old Rd" };
    const diff = await diffOf([base, gone], [base]);
    eq("a site absent this week is a removed site", diff.removedSites.length, 1);
    eq("  it is not marked", diff.counts.marked, 0);
  }

  // ---------------------------------------------------------------- the row-key trap
  section("Row matching (the trap)");

  {
    // Address corrected, dates identical. An address key would report this as a removal
    // plus a new site.
    const diff = await diffOf([base], [{ ...base, address: "177 Corrected St" }]);
    eq("address change alone produces no marks", diff.counts.marked, 0);
    eq("  no phantom new site", diff.newSites.length, 0);
    eq("  no phantom removed site", diff.removedSites.length, 0);
  }

  {
    // Address corrected AND dates moved. An address key would lose the marks entirely.
    const diff = await diffOf(
      [base],
      [{ ...base, address: "298 Corrected St", constStart: d(2026, 9, 15) }],
    );
    eq("address change plus date move still marks the date", diff.counts.marked, 1);
    eq("  and reports no new site", diff.newSites.length, 0);
  }

  {
    // Stand # is blank on a third of real rows, so it must not be load-bearing.
    const a: SiteSpec = { ...base, stand: "", name: "NoStand A, IL\n(A St)", address: "1 A St" };
    const b: SiteSpec = { ...base, stand: "", name: "NoStand B, IL\n(B St)", address: "1 B St" };
    const diff = await diffOf([a, b], [a, { ...b, opening: d(2027, 1, 5) }]);
    eq("rows with blank Stand # still match", diff.counts.marked, 1);
    eq("  the right row was matched", diff.changes[0].storeName, "NoStand B, IL (B St)");
  }

  {
    const messy: SiteSpec = { ...base, name: "Spaced, PA \n(Third St)" };
    const tidy: SiteSpec = { ...base, name: "Spaced, PA (Third St)", opening: d(2027, 2, 2) };
    const diff = await diffOf([messy], [tidy]);
    eq("whitespace and newline differences in the name still match", diff.counts.marked, 1);
  }

  {
    const diff = await diffOf([base], [{ ...base, contractExec: d(2026, 1, 1) }]);
    eq("a change outside the four watched columns is ignored", diff.changes.length, 0);
  }

  {
    const diff = await diffOf(
      [{ ...base, blankRowAfter: true }],
      [{ ...base, blankRowAfter: true, opening: d(2026, 12, 27) }],
    );
    eq("fully blank rows are skipped", diff.counts.marked, 1);
    eq("  and do not become sites", diff.counts.sitesCompared, 1);
  }

  // ---------------------------------------------------------------- file-shape tolerance
  section("File shape tolerance");

  {
    const diff = await diffOf([base], [{ ...base, opening: d(2026, 12, 27) }], {
      previousVariant: "trimmed",
      currentVariant: "full",
    });
    eq("the trimmed variant can be last week's file", diff.counts.marked, 1);
  }

  {
    const diff = await diffOf([base], [{ ...base, opening: d(2026, 12, 27) }], {
      previousVariant: "full",
      currentVariant: "trimmed",
    });
    eq("the trimmed variant can be this week's file", diff.counts.marked, 1);
  }

  {
    const loaded = await loadWorkbook(
      await buildWorkbookBuffer([base], { extraTitleRow: true }),
    );
    eq("a leading title row does not break header detection", loaded.parsed.rows.length, 1);
    eq("  headers were found on row 3", loaded.parsed.headerRowNumber, 3);
  }

  {
    const loaded = await loadWorkbook(
      await buildWorkbookBuffer([base], { sheetName: "Pipeline" }),
    );
    eq("a differently named sheet still parses", loaded.parsed.rows.length, 1);
  }

  // ---------------------------------------------------------------- loud failures
  section("Failing loudly instead of reporting wrongly");

  {
    const twin: SiteSpec = { ...base, address: "2 Main St", stand: "101" };
    let error: unknown = null;
    try {
      await diffOf([base], [base, twin]);
    } catch (caught) {
      error = caught;
    }
    check("a duplicate store name raises an error", error instanceof PipelineDiffError);
    check(
      "  the error names the rows",
      error instanceof PipelineDiffError && /rows \d+, \d+/.test(error.detail ?? ""),
      error instanceof PipelineDiffError ? error.detail : String(error),
    );
  }

  {
    // A file whose watched columns are gone should stop, not silently compare nothing.
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Summary Table");
    sheet.addRow(["Stand #", "Store Name\n(Municipality)", "Address", "Market"]);
    sheet.addRow(["1", "Somewhere, IL\n(X)", "1 X St", "IL"]);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const loaded = await loadWorkbook(buffer);
    let error: unknown = null;
    try {
      compareSheets(loaded.parsed, loaded.parsed);
    } catch (caught) {
      error = caught;
    }
    check("a missing watched column raises an error", error instanceof PipelineDiffError);
    check(
      "  the error lists which columns",
      error instanceof PipelineDiffError &&
        (error.detail ?? "").includes(WATCHED_LABELS["opening date"]),
      error instanceof PipelineDiffError ? error.detail : String(error),
    );
  }

  {
    let error: unknown = null;
    try {
      await loadWorkbook(Buffer.from("this is not a workbook"));
    } catch (caught) {
      error = caught;
    }
    check("a non-workbook file raises a readable error", error instanceof PipelineDiffError);
  }

  {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Summary Table");
    sheet.addRow(["Stand #", "Store Name\n(Municipality)", "Address", "Const. Start", "Building Drop", "Project Turnover", "Opening Date"]);
    sheet.addRow(["1", null, "1 X St", null, null, null, null]);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    let error: unknown = null;
    try {
      await loadWorkbook(buffer);
    } catch (caught) {
      error = caught;
    }
    check("a row with data but no store name raises an error", error instanceof PipelineDiffError);
  }

  // ---------------------------------------------------------------- output fidelity
  section("Output fidelity");

  {
    // The bug this whole app could have shipped: xlsx cells share style records, and mutating
    // cell.font bleeds red across every cell sharing the style.
    const sites: SiteSpec[] = Array.from({ length: 30 }, (_, index) => ({
      stand: String(300 + index),
      name: `Bulk ${index}, IL\n(St ${index})`,
      address: `${index} Bulk St`,
      constStart: d(2026, 9, 1),
      buildingDrop: d(2026, 9, 22),
      turnover: d(2026, 12, 1),
      opening: d(2026, 12, 20),
    }));
    const buffer = await buildWorkbookBuffer(sites);

    const before = await loadWorkbook(buffer);
    const beforeSignatures = new Map<string, string>();
    for (let row = 1; row <= before.sheet.rowCount; row += 1) {
      for (let col = 1; col <= before.sheet.columnCount; col += 1) {
        beforeSignatures.set(`${row},${col}`, cellSignature(before.sheet.getCell(row, col)));
      }
    }

    // Confirm the hazard actually exists in this fixture, so the check below is meaningful.
    const naive = await loadWorkbook(buffer);
    const naiveCell = naive.sheet.getCell(5, 12);
    naiveCell.font = { ...naiveCell.font, color: { argb: RED } };
    let bled = 0;
    for (let row = 1; row <= naive.sheet.rowCount; row += 1) {
      for (let col = 1; col <= naive.sheet.columnCount; col += 1) {
        if (row === 5 && col === 12) continue;
        if (naive.sheet.getCell(row, col).font?.color?.argb === RED) bled += 1;
      }
    }
    check(
      "the shared-style hazard is real in this fixture (guards the check below)",
      bled > 0,
      `naive cell.font assignment bled to ${bled} other cells`,
    );

    const marked = await loadWorkbook(buffer);
    const targets: Array<[number, number]> = [
      [5, 12],
      [5, 15],
      [9, 13],
    ];
    for (const [row, col] of targets) markCellRed(marked.sheet.getCell(row, col));
    const out = Buffer.from(await marked.workbook.xlsx.writeBuffer());
    const reread = await loadWorkbook(out);

    const targetSet = new Set(targets.map(([row, col]) => `${row},${col}`));
    let unintended = 0;
    let appliedCorrectly = 0;
    for (let row = 1; row <= reread.sheet.rowCount; row += 1) {
      for (let col = 1; col <= reread.sheet.columnCount; col += 1) {
        const id = `${row},${col}`;
        const cell = reread.sheet.getCell(row, col);
        const changed = beforeSignatures.get(id) !== cellSignature(cell);
        if (targetSet.has(id)) {
          const source = before.sheet.getCell(row, col);
          if (
            cell.font?.color?.argb === RED &&
            sig(cell.value) === sig(source.value) &&
            sig(cell.numFmt) === sig(source.numFmt)
          ) {
            appliedCorrectly += 1;
          }
        } else if (changed) {
          unintended += 1;
        }
      }
    }
    eq("marking 3 cells changes exactly 3 cells", unintended, 0);
    eq("  all 3 marks survive the write/read round trip", appliedCorrectly, targets.length);
  }

  {
    // A no-op round trip must be cell-for-cell identical.
    const buffer = await buildWorkbookBuffer([base, { ...base, name: "Second, IL\n(Two St)", address: "2 Two St" }]);
    const first = await loadWorkbook(buffer);
    const out = Buffer.from(await first.workbook.xlsx.writeBuffer());
    const second = await loadWorkbook(out);
    let differing = 0;
    for (let row = 1; row <= first.sheet.rowCount; row += 1) {
      for (let col = 1; col <= first.sheet.columnCount; col += 1) {
        if (cellSignature(first.sheet.getCell(row, col)) !== cellSignature(second.sheet.getCell(row, col))) {
          differing += 1;
        }
      }
    }
    eq("a no-op round trip is cell-for-cell identical", differing, 0);
    eq(
      "  frozen panes survive",
      sig(second.sheet.views),
      sig(first.sheet.views),
    );
    eq("  merges survive", sig([...second.sheet.model.merges].sort()), sig([...first.sheet.model.merges].sort()));
  }

  {
    // End to end, including the added sheet.
    const previous = [base, { ...base, name: "Notes, IL\n(NA St)", address: "3 NA St", stand: "150" }];
    const current: SiteSpec[] = [
      { ...base, constStart: d(2026, 9, 8) },
      { ...base, name: "Notes, IL\n(NA St)", address: "3 NA St", stand: "150", buildingDrop: "N/A" },
      { ...base, name: "Brand New, PA\n(New St)", address: "4 New St", stand: "160" },
    ];
    const previousLoaded = await loadWorkbook(await buildWorkbookBuffer(previous));
    const currentLoaded = await loadWorkbook(await buildWorkbookBuffer(current));
    const diff = compareSheets(previousLoaded.parsed, currentLoaded.parsed);
    applyDiff(currentLoaded.workbook, currentLoaded.sheet, diff, {
      previousName: "Pipeline 8.7.2026.xlsx",
      currentName: "Pipeline 8.14.2026.xlsx",
    });
    const out = Buffer.from(await currentLoaded.workbook.xlsx.writeBuffer());
    const reread = await loadWorkbook(out);

    const changesSheet = reread.workbook.getWorksheet(CHANGES_SHEET);
    check("the output carries a Changes sheet", changesSheet !== undefined);

    const redCells: string[] = [];
    for (let row = 1; row <= reread.sheet.rowCount; row += 1) {
      for (let col = 1; col <= reread.sheet.columnCount; col += 1) {
        if (reread.sheet.getCell(row, col).font?.color?.argb === RED) redCells.push(`${row},${col}`);
      }
    }
    eq("only the moved date is red in the report sheet", redCells.length, 1);
    eq("  the build-method note left no mark", diff.counts.buildMethodNotes, 1);
    eq("  the new site left no mark", diff.newSites.length, 1);

    const text = JSON.stringify(changesSheet?.getSheetValues() ?? []);
    check("  the Changes sheet names the new site", text.includes("Brand New, PA (New St)"));
    check("  the Changes sheet records the build-method note", text.includes("Stick build"));
    check("  the Changes sheet reports days moved", text.includes("7"));
  }

  {
    // The real report goes out with an active filter hiding archived stores. If marking ever
    // unhid those rows, sites deliberately kept off the corporate report would appear in it.
    const sites: SiteSpec[] = [
      { ...base, name: "Archived, IL\n(Old St)", address: "1 Old St", devStatus: "Open (Archive)", hidden: true },
      { ...base, name: "Visible, IL\n(New St)", address: "2 New St" },
      { ...base, name: "Archived Two, IL\n(Older St)", address: "3 Older St", devStatus: "Open (Archive)", hidden: true },
    ];
    const previousLoaded = await loadWorkbook(await buildWorkbookBuffer(sites));
    const currentLoaded = await loadWorkbook(
      await buildWorkbookBuffer(
        sites.map((site) =>
          site.name.startsWith("Visible") ? { ...site, opening: d(2027, 3, 3) } : site,
        ),
      ),
    );
    const hiddenBefore = currentLoaded.sheet.getRows(1, currentLoaded.sheet.rowCount)
      ?.filter((row) => row.hidden)
      .map((row) => row.number) ?? [];

    const diff = compareSheets(previousLoaded.parsed, currentLoaded.parsed);
    applyDiff(currentLoaded.workbook, currentLoaded.sheet, diff, {
      previousName: "a.xlsx",
      currentName: "b.xlsx",
    });
    const out = Buffer.from(await currentLoaded.workbook.xlsx.writeBuffer());
    const reread = await loadWorkbook(out);
    const hiddenAfter = reread.sheet.getRows(1, reread.sheet.rowCount)
      ?.filter((row) => row.hidden)
      .map((row) => row.number) ?? [];

    check("the fixture actually has hidden rows (guards the check below)", hiddenBefore.length === 2, `hidden: ${hiddenBefore.join(", ")}`);
    eq("hidden rows stay hidden through marking and write", hiddenAfter, hiddenBefore);
    eq("  and hidden rows are still compared", diff.counts.sitesCompared, 3);
    eq("  the visible row's change is marked", diff.counts.marked, 1);
  }

  {
    // Re-running must replace the Changes sheet, not stack up copies.
    const previousLoaded = await loadWorkbook(await buildWorkbookBuffer([base]));
    const currentLoaded = await loadWorkbook(
      await buildWorkbookBuffer([{ ...base, opening: d(2026, 12, 27) }]),
    );
    const diff = compareSheets(previousLoaded.parsed, currentLoaded.parsed);
    const meta = { previousName: "a.xlsx", currentName: "b.xlsx" };
    applyDiff(currentLoaded.workbook, currentLoaded.sheet, diff, meta);
    applyDiff(currentLoaded.workbook, currentLoaded.sheet, diff, meta);
    const names = currentLoaded.workbook.worksheets.map((sheet) => sheet.name);
    eq(
      "applying twice yields one Changes sheet",
      names.filter((name) => name === CHANGES_SHEET).length,
      1,
    );
  }

  // ---------------------------------------------------------------- filter preservation
  section("Autofilter preservation");

  {
    const sites: SiteSpec[] = [
      { ...base, name: "Archived, IL\n(Old St)", address: "1 Old St", devStatus: "Open (Archive)", hidden: true },
      { ...base, name: "Visible, IL\n(New St)", address: "2 New St", devStatus: "Entitlement" },
    ];
    const filtered = { appliedFilter: ["Construction", "Entitlement"] };
    const previousBuffer = await buildWorkbookBuffer(sites, filtered);
    const currentBuffer = await buildWorkbookBuffer(
      sites.map((s) => (s.name.startsWith("Visible") ? { ...s, opening: d(2027, 3, 3) } : s)),
      filtered,
    );

    // The fixture must actually carry an applied filter, or the checks below prove nothing.
    const sourceState = extractFilterState(currentBuffer, "Summary Table");
    check("the fixture carries an applied filter (guards the checks below)", sourceState !== null);
    eq("  filterMode is set on the source", sourceState?.filterMode, true);

    const previousLoaded = await loadWorkbook(previousBuffer);
    const currentLoaded = await loadWorkbook(currentBuffer);
    const diff = compareSheets(previousLoaded.parsed, currentLoaded.parsed);
    applyDiff(currentLoaded.workbook, currentLoaded.sheet, diff, {
      previousName: "a.xlsx",
      currentName: "b.xlsx",
    });
    const written = await currentLoaded.workbook.xlsx.writeBuffer();

    // What ExcelJS alone produces — the behaviour being fixed.
    const before = extractFilterState(Buffer.from(written), "Summary Table");
    check("ExcelJS alone loses the criteria (guards the fix below)", before === null);

    const patched = Buffer.from(
      applyFilterState(new Uint8Array(written as ArrayBuffer), "Summary Table", sourceState!),
    );
    const after = extractFilterState(patched, "Summary Table");
    check("the criteria survive into the output", after !== null);
    eq("  filterMode survives", after?.filterMode, true);
    check(
      "  the filtered-out value is listed in the criteria",
      (after?.autoFilter ?? "").includes('val="Entitlement"'),
      after?.autoFilter,
    );

    // The trap: copying `xr:uid` verbatim into a root that never declares `xr` is exactly what
    // makes Excel offer to repair the file.
    check(
      "  no namespaced attributes are carried across",
      !/\s[A-Za-z_][\w.-]*:[A-Za-z_][\w.-]*\s*=/.test(after?.autoFilter ?? ""),
      after?.autoFilter,
    );

    const sheetXml = strFromU8(unzipSync(new Uint8Array(patched))["xl/worksheets/sheet1.xml"]);
    const undeclared = [...sheetXml.matchAll(/<[A-Za-z]+\b[^>]*?\s([A-Za-z_][\w.-]*):[A-Za-z_][\w.-]*=/g)]
      .map((m) => m[1])
      .filter((prefix) => prefix !== "xmlns")
      .filter((prefix) => !new RegExp(`xmlns:${prefix}=`).test(sheetXml));
    eq("  every namespace prefix used in the sheet is declared", [...new Set(undeclared)], []);

    check("  sheetPr is the first child of worksheet", /<worksheet\b[^>]*><sheetPr\b/.test(sheetXml));
    check(
      "  autoFilter still sits after sheetData",
      sheetXml.indexOf("</sheetData>") < sheetXml.indexOf("<autoFilter"),
    );

    const workbookXml = strFromU8(unzipSync(new Uint8Array(patched))["xl/workbook.xml"]);
    check(
      "  _FilterDatabase is scoped to its sheet and hidden",
      /_xlnm\._FilterDatabase" localSheetId="0" hidden="1"/.test(workbookXml),
      workbookXml.match(/<definedName[^>]*_FilterDatabase[^>]*>/)?.[0],
    );

    // The output must still be a readable workbook with the marks and hidden rows intact.
    const reread = await loadWorkbook(patched);
    eq("  the patched file still opens", reread.parsed.rows.length, 2);
    eq("  sheets are intact", reread.workbook.worksheets.map((w) => w.name).includes(CHANGES_SHEET), true);
    const stillHidden = reread.sheet.getRows(1, reread.sheet.rowCount)?.filter((r) => r.hidden).length ?? 0;
    eq("  hidden rows are still hidden", stillHidden, 1);
    let reds = 0;
    for (let r = 1; r <= reread.sheet.rowCount; r += 1)
      for (let c = 1; c <= reread.sheet.columnCount; c += 1)
        if (reread.sheet.getCell(r, c).font?.color?.argb === RED) reds += 1;
    eq("  the mark survived the patch", reds, 1);
  }

  {
    // A source with no applied filter must not gain one.
    const buffer = await buildWorkbookBuffer([base]);
    eq("a source without criteria yields no state", extractFilterState(buffer, "Summary Table"), null);
  }

  {
    // Anything unexpected must return the input untouched rather than risk a corrupt file.
    const junk = new Uint8Array([1, 2, 3, 4, 5]);
    const state = { autoFilter: '<autoFilter ref="A1:B2"/>', filterMode: true };
    eq(
      "a non-zip input is returned untouched",
      Buffer.from(applyFilterState(junk, "Summary Table", state)).equals(Buffer.from(junk)),
      true,
    );
    const good = await buildWorkbookBuffer([base]);
    eq(
      "an unknown sheet name leaves the file untouched",
      Buffer.from(applyFilterState(good, "No Such Sheet", state)).equals(good),
      true,
    );
  }

  section("Output filename");
  eq(
    "the filename carries both weeks",
    outputFilename("Who Brew Pipeline 8.7.2026 - With Open and Entity.xlsx", "Who Brew Pipeline 8.14.2026 - With Open and Entity.xlsx"),
    "Who Brew Pipeline 8.14.2026 - With Open and Entity - changes vs 8.7.2026.xlsx",
  );
  eq(
    "  and degrades gracefully without dates",
    outputFilename("last.xlsx", "this.xlsx"),
    "this - changes.xlsx",
  );

  console.log(
    `\n${failures.length === 0 ? "PASS" : "FAIL"} — ${passed} checks passed, ${failures.length} failed`,
  );
  if (failures.length > 0) {
    console.log("\nFailures:");
    for (const failure of failures) console.log(`  - ${failure}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error("\nverify crashed:", error);
  process.exit(1);
});
