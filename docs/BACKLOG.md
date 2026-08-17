# pipeline-diff — BACKLOG

Reasoning layer. **Tasks live in GitHub Issues**, not here. This file holds standing
constraints, framing, Someday-with-a-reason, and the do-not-build list.

## Standing constraints

- **No work data in this repo, ever.** `.gitignore` excludes `*.xlsx`. Fixtures are generated
  by script. If a real file is ever needed to reproduce a bug, it stays outside the repo and is
  referenced by path.
- **Nothing leaves the browser.** Any change that introduces an upload, a fetch of file
  content, an analytics call, or a server-side parse breaks the premise the tool was built on.
  See `DECISIONS.md`.
- **Never assign `cell.font` in ExcelJS.** Always replace `cell.style`. This is enforced by a
  verify check; if that check is ever removed, this bug returns silently.
- **The `Summary Table` sheet in the output must differ from this week's input only by red
  marks.** It is the sheet that goes to corporate.

## Framing worth keeping

- **The tool is deliberately stricter than the manual pass.** On the validation pair it caught
  a 3-day `Building Drop` move that had been missed by hand. That is the point of it — so
  resist any future "match Luke's output exactly" framing. The one intentional human rule
  (`Building Drop` / `N/A`) is encoded; the rest of the differences are catches.
- **The hard part of this job was never the diff — it was the row key.** Both obvious keys
  produce reports that look right and are wrong. Any future change to matching logic deserves
  the same scrutiny.
- **Two file variants circulate** (full, and trimmed for a different audience). Header-name
  matching is what makes that a non-issue; positional column access would reintroduce it.

## Someday, with reasons

- **Configurable watched columns.** The other date columns (`Contract Execution Date`,
  `Initial Permit Submittal Date`, `All Permits Received`, `TCO`, `C of O`) are deliberately
  untracked — a Contract Execution change in the sample pair was intentionally left unmarked.
  Worth adding only if he ever needs to review a different slice; the four are the report.
- **Remember last week's file between runs.** Would cut the drag-and-drop to one file. Needs
  local persistence of work data on disk, which is a bigger question than it saves — currently
  the app holds nothing after the tab closes.
- **Days-moved severity.** The summary sheet reports days moved; colour-coding large slips
  differently was considered and left out because red is the established convention and a
  second colour dilutes it.
- **Restore the autofilter criteria in the output.** Hidden rows already stay hidden, so the
  report is correct; what is missing is the funnel icon and the stored filter criteria. Doing it
  means patching the xlsx XML after ExcelJS writes, and getting element order wrong produces an
  Excel repair prompt — worse than the thing being fixed. Only worth it with a real Excel open
  as the test. See `DECISIONS.md`.
- **Store-name rename handling.** A renamed site currently reads as one removal plus one
  addition. Visible on the summary sheet rather than silent, so it is not urgent. A fuzzy
  match would risk pairing genuinely different sites, which is worse.

## ⛔ Do not build

- **Editing dates in the app.** Excel is the source of truth. A tool that both reports and
  edits invites the two to disagree.
- **Emailing the report from the app.** Personal Resend infrastructure has no business
  touching a work distribution list.
- **Storing weekly history / a trend chart.** That is a database of work data, which is the
  one thing this design exists to avoid. The weekly files on disk already are the history.
- **Multi-user or auth.** One user, one machine.
