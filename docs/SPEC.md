# pipeline-diff — SPEC

## Thesis

Each week the 7 Brew pipeline status report is reissued. Four key dates on each site can
move, and the ones that moved have to be marked in red before the report goes out.
**pipeline-diff does that comparison mechanically**: drop in last week's workbook and this
week's, get back this week's workbook with the changed dates marked, plus a summary sheet to
review before sending.

## Who it's for

Luke, alone. One user, one machine, no accounts, no sign-in.

## Hero question

**"Which key dates moved since last week?"**

## In scope

- Drop last week's `.xlsx` and this week's `.xlsx` into two zones.
- Compare the four key date columns and identify every change.
- Show the change list **on screen first**, so it can be reviewed before anything is downloaded.
- Produce a download: a copy of **this week's** workbook, red font on the changed dates,
  plus an added summary sheet.

## Out of scope

- **Any server round-trip.** Files are read and written entirely in the browser. Nothing is
  uploaded, stored, or transmitted. This is a hard constraint, not a preference — see
  `DECISIONS.md`.
- Comparing non-date columns (Contract Status, Development Status, Entity, Action Items).
  These change often and are deliberately not tracked.
- Editing dates in the app. It is read-and-report only; the source of truth stays in Excel.
- Emailing or distributing the report.
- Multiple users, history, or storing past weeks.

## Input shape

Verified against the real 2026 weekly files.

- Sheet **`Summary Table`**. Row 1 is banner grouping (`Site Characteristics`, `Key Dates`),
  **row 2 is the real header row**, data starts row 3. A second sheet `Sheet1` is empty.
- 18 columns, `A:R`. Two variants of each week's file circulate — a full one and one with
  columns removed for a different audience — so **columns are matched by header name, never
  by position**, and either variant may be dropped in either zone.
- Fully blank rows are skipped.

## The comparison rules

These are the heart of the app. Each is derived from the real files, not assumed.

1. **Row identity is `Store Name (Municipality)`** — trimmed, embedded newlines collapsed to
   a space.
   - **Not `Stand #`**: blank on 56 of ~149 rows.
   - **Not `Address`**: addresses get corrected week to week (two did in the 8.7 → 8.14
     pair). Keying on address reports one site as a deletion plus a new site, and misses the
     date moves entirely.
2. **Watched columns:** `Const. Start`, `Building Drop`, `Project Turnover`, `Opening Date`.
3. **A watched value that differs from last week is marked red font** (`FFFF0000`), matching
   the existing convention in the workbook. Red **font**, not fill.
4. **Exception — `Building Drop` to or from `N/A` is not a schedule change.** It records a
   stick build rather than modular, so there is no building-drop event to date. It is **not
   marked red**; it appears on the summary sheet as a build-method note. `N/A` occurs only in
   this column (58 occurrences across the sample pair).
5. **A site only in this week is new.** Nothing moved, so its dates are **not marked red**;
   it is listed on the summary sheet.
6. **A site only in last week is removed.** Listed on the summary sheet.
7. **A duplicate row key is a hard error**, surfaced in the UI, not a silently wrong report.

## Output

A copy of this week's workbook, byte-faithful except for two deliberate changes:

- Red font on the changed watched dates. Cell value, number format, typeface, borders, fills,
  merges, frozen panes, column widths and row heights are all preserved.
- **An added `Changes` sheet**: every change (site, column, last week, this week, days moved),
  then new sites, removed sites, and build-method notes. This is the review surface before the
  report goes out. The `Summary Table` sheet stays a clean copy so the outgoing report is
  unchanged apart from the marks.

Filename carries both dates so outputs never collide.

## Acceptance criteria

- `[verify]` A synthetic fixture pair encoding **every** rule above produces exactly the
  expected mark set — no misses, no extras.
- `[verify]` **Marking N cells changes exactly N cells.** xlsx cells share style records;
  the obvious ExcelJS call mutates the shared record and bleeds red across hundreds of
  unrelated cells. See `DECISIONS.md`.
- `[verify]` A no-op round trip (read, write, no marks) yields a workbook identical
  cell-for-cell in value, number format, font, fill, border and alignment, plus identical
  merges, frozen panes, widths and row heights.
- `[verify]` Column resolution works when the two files carry different column sets, and
  fails loudly when a watched column is absent.
- `[verify]` A duplicate store name raises an error rather than producing a report.
- `[verify]` `Building Drop` → `N/A` produces no red mark but does produce a summary note.
- `[verify]` A site present only in this week produces no red marks.
- `[verify]` The autofilter criteria and `filterMode` survive into the output, with **no
  undeclared namespace prefix** and `sheetPr`/`autoFilter` in schema order — either mistake
  makes Excel offer to repair the file.
- `[verify]` Filter patching **fails closed**: unexpected input returns the workbook untouched.
- `[smoke]` The real 8.7 → 8.14 pair reproduces **all 32 manual marks** and flags the
  one Building Drop change that was missed by hand. Run locally; these files are work
  data and are never committed.
- `[manual]` The downloaded file opens in Excel with **no repair prompt**.
- `[manual]` Light and dark themes both legible; the page does not scroll when there is
  nothing to scroll.

## Known limitations

- **Printer settings are dropped** (`printerSettings1.bin`); page orientation and margins
  survive in `pageSetup`. A leftover Datarails defined name is also dropped.
- The autofilter **is** carried across — criteria, `filterMode` and the sheet-scoped
  `_xlnm._FilterDatabase` name — by patching the XML after ExcelJS writes. It fails closed:
  anything unexpected yields the untouched output. See `preserve-filter.ts` and `DECISIONS.md`.
- **A renamed store reads as one removed site plus one new site**, since matching is by name.
  It surfaces on the summary sheet rather than silently.

## Non-goals that are worth stating

The tool is **deliberately more thorough than the manual process**. On the sample pair it
catches a 3-day `Building Drop` move that was missed by hand. It is not trying to reproduce
human omissions — only the one deliberate rule (`Building Drop` / `N/A`) is encoded as an
exception.
