import { readFile, writeFile } from "node:fs/promises";
import { compareSheets } from "../src/lib/compare";
import { applyDiff, RED } from "../src/lib/mark";
import { applyFilterState, extractFilterState } from "../src/lib/preserve-filter";
import { loadWorkbook } from "../src/lib/workbook";

/**
 * Ground-truth check against two real weekly files.
 *
 * The files are work data and live outside the repo. This script reads them from wherever they
 * are, compares the marks the app produces to the red font already present in this week's
 * file, and reports any disagreement.
 *
 *   npm run smoke -- "<last week.xlsx>" "<this week.xlsx>"
 *
 * The app is deliberately stricter than the manual pass, so extra marks are expected and
 * listed rather than treated as failures. A *missing* mark is a real failure.
 */

const [previousPath, currentPath, outputPath] = process.argv.slice(2);

if (!previousPath || !currentPath) {
  console.error(
    'usage: npm run smoke -- "<last week.xlsx>" "<this week.xlsx>" ["<output.xlsx>"]\n' +
      "  Both inputs stay outside the repo; nothing is copied in.\n" +
      "  Pass an output path to write the marked workbook, exactly as the app would.",
  );
  process.exit(2);
}

const currentBytes = await readFile(currentPath);
const previous = await loadWorkbook(await readFile(previousPath));
const current = await loadWorkbook(currentBytes);
const diff = compareSheets(previous.parsed, current.parsed);

// The red font already in this week's file is the manual pass, done by hand.
const manual = new Set<string>();
for (let row = 1; row <= current.sheet.rowCount; row += 1) {
  for (let col = 1; col <= current.sheet.columnCount; col += 1) {
    if (current.sheet.getCell(row, col).font?.color?.argb === RED) manual.add(`${row},${col}`);
  }
}

const produced = new Map<string, string>();
for (const change of diff.changes) {
  if (!change.marked) continue;
  produced.set(
    `${change.rowNumber},${change.columnIndex}`,
    `${change.storeName} — ${change.columnLabel}: ${change.beforeText} -> ${change.afterText}` +
      (change.daysMoved === null ? "" : ` (${change.daysMoved}d)`),
  );
}

const missed = [...manual].filter((id) => !produced.has(id));
const extra = [...produced.keys()].filter((id) => !manual.has(id));

console.log(`last week : ${previousPath}`);
console.log(`this week : ${currentPath}`);
console.log(
  `\nsites compared      ${diff.counts.sitesCompared}` +
    `\nmarked by the app   ${produced.size}` +
    `\nmarked by hand      ${manual.size}` +
    `\nbuild-method notes  ${diff.counts.buildMethodNotes}` +
    `\nnew sites           ${diff.newSites.length}` +
    `\nremoved sites       ${diff.removedSites.length}`,
);

if (missed.length > 0) {
  console.log(`\nMISSED — marked by hand, not by the app (${missed.length}):`);
  for (const id of missed) {
    const [row, col] = id.split(",");
    console.log(`  row ${row}, col ${col}: ${current.sheet.getCell(+row, +col).text}`);
  }
}

if (extra.length > 0) {
  console.log(`\nAdditional catches — flagged by the app, not marked by hand (${extra.length}):`);
  for (const id of extra) console.log(`  ${produced.get(id)}`);
}

if (diff.counts.buildMethodNotes > 0) {
  console.log("\nBuild-method notes (correctly not marked):");
  for (const change of diff.changes.filter((c) => c.kind === "buildMethod")) {
    console.log(`  ${change.storeName} — ${change.columnLabel}: ${change.beforeText} -> ${change.afterText}`);
  }
}

if (diff.newSites.length > 0) {
  console.log("\nNew sites:");
  for (const site of diff.newSites) console.log(`  ${site.storeName} (${site.address})`);
}
if (diff.removedSites.length > 0) {
  console.log("\nRemoved sites:");
  for (const site of diff.removedSites) console.log(`  ${site.storeName} (${site.address})`);
}

if (outputPath) {
  // Mirrors src/lib/run.ts exactly, so what is written here is what the app downloads.
  applyDiff(current.workbook, current.sheet, diff, {
    previousName: previousPath.split(/[\\/]/).pop() ?? previousPath,
    currentName: currentPath.split(/[\\/]/).pop() ?? currentPath,
  });
  const written = await current.workbook.xlsx.writeBuffer();
  const filter = extractFilterState(currentBytes, current.sheet.name);
  const bytes = filter
    ? applyFilterState(new Uint8Array(written as ArrayBuffer), current.sheet.name, filter)
    : new Uint8Array(written as ArrayBuffer);
  await writeFile(outputPath, bytes);
  console.log(
    `\nwrote ${outputPath} (${(bytes.byteLength / 1024).toFixed(0)} KB)` +
      `\n  autofilter criteria carried across: ${filter ? "yes" : "no (source had none applied)"}`,
  );
}

console.log(
  missed.length === 0
    ? `\nPASS — reproduced all ${manual.size} manual marks, plus ${extra.length} additional ${extra.length === 1 ? "catch" : "catches"}.`
    : `\nFAIL — ${missed.length} manual ${missed.length === 1 ? "mark was" : "marks were"} not reproduced.`,
);
process.exit(missed.length === 0 ? 0 : 1);
