import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

/**
 * Carry the sheet's autofilter across to the output workbook.
 *
 * ExcelJS keeps the autofilter *range* but drops the filter **criteria** and `filterMode`.
 * Rows that were filtered out stay hidden, so nothing leaks — but Excel no longer knows they
 * are hidden *by a filter*, which means the filtered-out value stops appearing in the column's
 * dropdown. Recovering it costs an unhide-and-refilter every week.
 *
 * ExcelJS has no API for filter criteria, so the elements are copied at the XML level from the
 * source workbook into the one ExcelJS produced. That is only safe if the injected XML lands in
 * schema order and carries no undeclared namespace prefixes — either mistake makes Excel show a
 * repair prompt on open. Both are handled below, and the whole thing is best-effort: if
 * anything about the source is unexpected, the output is returned untouched rather than risking
 * a corrupt workbook.
 */

const WORKBOOK = "xl/workbook.xml";
const WORKBOOK_RELS = "xl/_rels/workbook.xml.rels";

export interface FilterState {
  /** `<autoFilter …>…</autoFilter>`, cleaned of namespaced attributes. */
  autoFilter: string;
  /** True when the source had `filterMode="1"` — i.e. the filter was actually applied. */
  filterMode: boolean;
}

type Files = Record<string, Uint8Array>;

/**
 * Strip attributes carrying a namespace prefix.
 *
 * The source markup includes things like `xr:uid="{…}"`, whose prefix is declared on the source
 * worksheet root. ExcelJS's root does not declare it, so copying the attribute across would
 * produce XML Excel refuses to open. Nothing meaningful to the filter is namespaced — `ref`,
 * `colId`, `val` are all plain — so dropping them is lossless here.
 */
function stripNamespacedAttributes(xml: string): string {
  return xml.replace(/\s+[A-Za-z_][\w.-]*:[A-Za-z_][\w.-]*\s*=\s*"[^"]*"/g, "");
}

function readText(files: Files, path: string): string | null {
  const entry = files[path];
  return entry ? strFromU8(entry) : null;
}

/** Resolve a sheet name to its part path, via workbook.xml and its rels. */
function sheetPath(files: Files, sheetName: string): string | null {
  const workbook = readText(files, WORKBOOK);
  const rels = readText(files, WORKBOOK_RELS);
  if (!workbook || !rels) return null;

  const sheetTag = [...workbook.matchAll(/<sheet\b[^>]*\/?>/g)]
    .map((match) => match[0])
    .find((tag) => {
      const name = /\bname="([^"]*)"/.exec(tag)?.[1];
      return name !== undefined && decodeXml(name) === sheetName;
    });
  if (!sheetTag) return null;

  const relId = /\br:id="([^"]+)"/.exec(sheetTag)?.[1];
  if (!relId) return null;

  const relTag = [...rels.matchAll(/<Relationship\b[^>]*\/?>/g)]
    .map((match) => match[0])
    .find((tag) => new RegExp(`\\bId="${relId}"`).test(tag));
  if (!relTag) return null;

  const target = /\bTarget="([^"]+)"/.exec(relTag)?.[1];
  if (!target) return null;

  const path = target.startsWith("/")
    ? target.slice(1)
    : `xl/${target.replace(/^\.\//, "")}`;
  return path in files ? path : null;
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Match an element that may be self-closing or have children. */
function matchElement(xml: string, tag: string): string | null {
  const selfClosing = new RegExp(`<${tag}\\b[^>]*/>`).exec(xml);
  const open = new RegExp(`<${tag}\\b[^>]*(?<!/)>`).exec(xml);
  if (open) {
    const close = xml.indexOf(`</${tag}>`, open.index);
    if (close !== -1) return xml.slice(open.index, close + tag.length + 3);
  }
  return selfClosing ? selfClosing[0] : null;
}

/** Read the filter state out of the workbook the user dropped in. */
export function extractFilterState(
  source: ArrayBuffer | Uint8Array,
  sheetName: string,
): FilterState | null {
  try {
    const files = unzipSync(toBytes(source));
    const path = sheetPath(files, sheetName);
    if (!path) return null;

    const xml = readText(files, path);
    if (!xml) return null;

    const autoFilter = matchElement(xml, "autoFilter");
    // Only worth carrying across if there are actual criteria; a bare range is what ExcelJS
    // already writes.
    if (!autoFilter || !/<filterColumn\b/.test(autoFilter)) return null;

    const sheetPr = matchElement(xml, "sheetPr");
    return {
      autoFilter: stripNamespacedAttributes(autoFilter),
      filterMode: sheetPr !== null && /\bfilterMode="1"/.test(sheetPr),
    };
  } catch {
    return null;
  }
}

/**
 * Write the filter state into ExcelJS's output.
 *
 * Returns the original bytes unchanged if anything is missing or unexpected — a workbook
 * without a funnel icon is a far better outcome than one Excel offers to repair.
 */
export function applyFilterState(
  output: ArrayBuffer | Uint8Array,
  sheetName: string,
  state: FilterState,
): Uint8Array {
  const original = toBytes(output);
  try {
    const files = unzipSync(original);
    const path = sheetPath(files, sheetName);
    if (!path) return original;

    let xml = readText(files, path);
    if (!xml) return original;

    // `autoFilter` belongs after sheetData and before mergeCells in CT_Worksheet. ExcelJS
    // already emits it in the right place, so replacing in situ preserves the ordering.
    const existingAutoFilter = matchElement(xml, "autoFilter");
    if (existingAutoFilter) {
      xml = xml.replace(existingAutoFilter, state.autoFilter);
    } else if (xml.includes("</sheetData>")) {
      xml = xml.replace("</sheetData>", `</sheetData>${state.autoFilter}`);
    } else {
      return original;
    }

    // `sheetPr` must be the first child of `worksheet`.
    if (state.filterMode) {
      const existingSheetPr = matchElement(xml, "sheetPr");
      if (existingSheetPr) {
        if (!/\bfilterMode=/.test(existingSheetPr)) {
          const withMode = existingSheetPr.replace(
            /^<sheetPr\b/,
            '<sheetPr filterMode="1"',
          );
          xml = xml.replace(existingSheetPr, withMode);
        }
      } else {
        const root = /<worksheet\b[^>]*>/.exec(xml);
        if (!root) return original;
        xml = xml.replace(root[0], `${root[0]}<sheetPr filterMode="1"/>`);
      }
    }

    files[path] = strToU8(xml);

    // `_xlnm._FilterDatabase` has to stay scoped to its sheet and hidden, or Excel treats it as
    // a stray workbook-level name. ExcelJS drops both attributes.
    const workbook = readText(files, WORKBOOK);
    if (workbook) {
      const index = sheetIndex(workbook, sheetName);
      if (index !== null) {
        const patched = workbook.replace(
          /<definedName name="_xlnm\._FilterDatabase"([^>]*)>/,
          (whole, attrs: string) =>
            /\blocalSheetId=/.test(attrs)
              ? whole
              : `<definedName name="_xlnm._FilterDatabase" localSheetId="${index}" hidden="1"${attrs}>`,
        );
        files[WORKBOOK] = strToU8(patched);
      }
    }

    return zipSync(files, { level: 6 });
  } catch {
    return original;
  }
}

function sheetIndex(workbookXml: string, sheetName: string): number | null {
  const tags = [...workbookXml.matchAll(/<sheet\b[^>]*\/?>/g)].map((match) => match[0]);
  const index = tags.findIndex((tag) => {
    const name = /\bname="([^"]*)"/.exec(tag)?.[1];
    return name !== undefined && decodeXml(name) === sheetName;
  });
  return index === -1 ? null : index;
}

function toBytes(data: ArrayBuffer | Uint8Array): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}
