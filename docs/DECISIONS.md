# pipeline-diff — DECISIONS

ADR-lite. Newest first. What was decided, why, and what was rejected.

---

## 2026-08-17 (later) — Reversed: the autofilter criteria ARE carried across

**Supersedes "Accepting the loss of autofilter criteria" below.**

**Decision:** copy the `<autoFilter>` criteria and `filterMode` from the source workbook into
ExcelJS's output at the XML level, in `src/lib/preserve-filter.ts`.

**Why the reversal:** the earlier decision rested on *"there is no way to verify the absence of
a repair prompt from here."* That stopped being true the moment Luke started opening the output
every week and reporting back — the risk I was avoiding became a two-minute check by the person
who already has the file open. The cost I had waved off was also real and recurring: without the
criteria Excel does not offer the filtered-out value in the dropdown, so every week meant select
all → unhide → re-filter, on a tool whose entire purpose is removing recurring steps.

**What made it safe enough to attempt:**

- **Schema order is respected.** `sheetPr` is inserted as the first child of `worksheet`;
  `autoFilter` is replaced in the position ExcelJS already emits it, between `sheetData` and
  `mergeCells`. Verified on real output: `sheetPr → dimension → sheetViews → sheetFormatPr →
  cols → sheetData → autoFilter → mergeCells → pageMargins → pageSetup`.
- **Namespaced attributes are stripped.** The source `autoFilter` carries `xr:uid`, whose prefix
  is declared only on the *source* worksheet root. Copying it verbatim into ExcelJS's root would
  produce XML Excel refuses to open — the exact repair prompt being avoided. Nothing the filter
  needs is namespaced. A check asserts every prefix used in the output sheet is declared.
- **`_xlnm._FilterDatabase` is re-scoped.** ExcelJS drops its `localSheetId` and `hidden`
  attributes, leaving what reads as a stray workbook-level name; both are restored, with the
  index computed rather than assumed.
- **It fails closed.** Any unexpected input — not a zip, unknown sheet, missing element — returns
  the untouched bytes. A workbook without a funnel icon beats one Excel offers to repair.

**Verified:** 85 checks pass, including a fixture whose filter markup is hand-written rather than
produced by this code, so the round trip tests the app instead of agreeing with itself. On the
real pair: zip intact, every XML part parses, all five criteria carried across, `filterMode`
restored, zero undeclared prefixes, 0 changed values, 0 changed number formats, all 43 hidden
rows identical, marks intact. The browser build produces byte-identical sheet XML to Node.

**The lesson worth keeping:** a risk assessment has inputs, and *"I can't test this"* is an input
that changes the moment someone who can test it is in the loop. Re-examine the reasoning when the
situation shifts rather than treating the earlier conclusion as settled.

---

## 2026-08-17 — Everything runs in the browser; nothing is uploaded

**Decision:** the app is a static page. Both workbooks are read, compared and written entirely
client-side. There is no API route, no database, no storage bucket, no telemetry.

**Why:** the input is work data. The cheapest way to guarantee it never lands somewhere it
shouldn't is for there to be nowhere for it to land. This also means zero infra: no Neon
project, no env vars, no secrets to rotate.

**Rejected:** a server-side parse (simpler libraries, no browser-compat concerns) — it would
put 7 Brew site schedules on a personal cloud account for no functional gain.

---

## 2026-08-17 — Local-only for now; deploy deferred, not ruled out

**Decision:** run it locally (`npm run dev`). No Vercel project yet. Because it is fully
client-side, deploying later is a config change rather than a rewrite.

**Why:** Vercel's Hobby plan is non-commercial-only, and this automates part of a work task.
Luke's read is that it stays a hobby app — he is automating one step of his own workflow to
learn how, not packaging or selling anything. That is a reasonable position; deferring the
deploy means the question does not have to be settled to get value from the tool.

**Revisit when:** he wants to use it from a machine that is not this one.

---

## 2026-08-17 — Row identity is Store Name, not Stand # or Address

**Decision:** match rows across the two weeks on `Store Name (Municipality)`.

**Why:** the two obvious keys are both wrong, and wrong in ways that produce a plausible but
incorrect report:

- **`Stand #` is blank on 56 of ~149 rows** — sites without an assigned number. Unusable.
- **`Address` gets edited.** Two sites had their street number corrected in the validation
  pair alone — one with unchanged dates, one whose dates had also moved. An address key reports
  each as a removal plus a new site, and reports none of the date movement.

`Store Name` is unique across every row of both sample files (148/148 and 149/149).

**Rejected:** a composite `Stand # + Name + Address` key — also unique, but it inherits the
address fragility for no benefit.

**Open question:** store names are hand-typed, so a typo correction would break a match the
same way an address change would. The duplicate-key error catches collisions; a *renamed*
site would currently read as one removal plus one addition. Acceptable for now — it is visible
on the summary sheet rather than silent.

---

## 2026-08-17 — `Building Drop` → `N/A` is not a schedule change

**Decision:** transitions to or from `N/A` in `Building Drop` are excluded from red marking
and reported as build-method notes instead.

**Why:** Luke's own rule, and it is a domain fact, not a preference — `N/A` there means the
store is a **stick build rather than modular**, so no building-drop event exists to have a
date. Marking it red would imply a schedule slip that did not happen. Verified: `N/A` appears
in this column and no other.

**Rejected:** treating any value change uniformly (simpler, one rule) — it would have produced
two false schedule alarms on the sample pair.

---

## 2026-08-17 — ExcelJS, with a hard rule about how styles are applied

**Decision:** use ExcelJS for both reading and writing. **Never assign `cell.font`; always
assign a fresh `cell.style` object.**

**Why:** ExcelJS round-trips these workbooks perfectly — 2,718 cells identical in value,
number format, font, fill, border and alignment, with merges, frozen panes, column widths and
row heights preserved.

But **xlsx cells share style records**, and `cell.font = { ...cell.font, color: … }` mutates
the shared record in place. Measured: marking **3** cells turned **943** cells red — every
cell that happened to share a style with a target. The report would have looked plausible and
been badly wrong.

`cell.style = { ...cell.style, font: { ...cell.font, color: { argb: "FFFF0000" } } }` replaces
the reference instead of mutating it: 0 unintended changes, marks correct, value and number
format intact. **This is now an acceptance criterion**, because it is the exact class of bug
that fails invisibly.

**Rejected:**
- **SheetJS community edition** — style writing is not in the free build, and styles are the
  entire output.
- **Patching the xlsx XML directly in the zip** — maximum fidelity, and it was the fallback if
  ExcelJS had mangled the round trip. It did not, and hand-editing `styles.xml` to add a sheet
  is materially more code to get wrong.

---

## 2026-08-17 — Accepting the loss of autofilter criteria, having checked what it costs

> ⚠️ **SUPERSEDED the same day** by the reversal at the top of this file. Kept for the
> reasoning, and because the way it went wrong is instructive.

**Decision:** let ExcelJS drop the sheet's active-filter definition rather than patching the
xlsx XML to restore it.

**Why:** the real report goes out with an autofilter on Development Status hiding
`Open (Archive)` stores — 43 hidden rows in the sample. Measured on real output:

- **Hidden rows stay hidden**, the same 43. Archived stores do not appear in the report, which
  is the part that would actually matter. There is a verify check pinning this.
- The autofilter *range* survives, so the dropdowns are still there.
- What is lost is the filter **criteria** and `filterMode="1"`, so Excel shows dropdown arrows
  without the active-filter funnel. Also dropped: `printerSettings1.bin` (portrait orientation
  and margins survive in `pageSetup`) and a `DR_LAST_REFRESH_ALL` Datarails defined name.

**Rejected:** unzipping ExcelJS's output and re-injecting the original `<sheetPr>` and
`<autoFilter>` elements. It would restore full fidelity, but the elements have to land in
schema order or Excel shows a repair prompt on open — and a repair prompt on a workbook going
to corporate is a far worse outcome than a missing funnel icon. There is no way to verify the
absence of that prompt from here, so the risky change is not worth making for the benefit.

**Revisit if:** recipients actually use the filters, or Luke has to re-apply the filter each
week. Then it is worth doing properly, with a real Excel open as the test.

---

## 2026-08-17 — Fixtures are synthetic; real files are never committed

**Decision:** the `verify` suite runs on small synthetic workbooks generated by script, each
encoding one rule. The real weekly files stay outside the repo, and `.gitignore` excludes
`*.xlsx`.

**Why:** the rules need regression cover, but the real files are work data and the repo is a
personal one. Synthetic fixtures are also better tests — each isolates a single rule, where
the real pair mixes all of them.

The real pair remains valuable as a **local** smoke check: it is the only ground truth for
"does this reproduce what Luke does by hand," having been validated at 32/32.

---

## 2026-08-17 — Summary sheet added to the output workbook

**Decision:** the output carries an extra `Changes` sheet. `Summary Table` stays a clean copy
of this week's report plus the red marks.

**Why:** Luke's ask — *"it gives me something to review before I send it out."* It is also the
only place new sites, removed sites and build-method notes can surface, since none of those
are red marks.

**Rejected:** marking new-site rows in `Summary Table` itself — the outgoing report should
differ from this week's file only by the red dates.
