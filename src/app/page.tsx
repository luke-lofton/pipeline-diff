"use client";

import { useEffect, useMemo, useState } from "react";
import { Brand } from "@/components/Brand";
import { FileDrop } from "@/components/FileDrop";
import { Results } from "@/components/Results";
import { SummaryPanel } from "@/components/SummaryPanel";
import { ThemeToggle } from "@/components/ThemeToggle";
import { runComparison, weekFromFilename, type ComparisonOutcome } from "@/lib/run";
import { PipelineDiffError } from "@/lib/types";

type State =
  | { status: "idle" }
  | { status: "working" }
  | { status: "done"; outcome: ComparisonOutcome }
  | { status: "error"; message: string; detail?: string };

export default function Page() {
  const [previousFile, setPreviousFile] = useState<File | null>(null);
  const [currentFile, setCurrentFile] = useState<File | null>(null);
  const [state, setState] = useState<State>({ status: "idle" });
  const [saving, setSaving] = useState(false);
  const [pickingFiles, setPickingFiles] = useState(true);

  /**
   * Dropping the weeks in the wrong zones inverts every change, and the result looks entirely
   * plausible — so if the filenames carry dates, say so before the comparison is trusted.
   */
  const looksSwapped = useMemo(() => {
    if (!previousFile || !currentFile) return false;
    const a = weekFromFilename(previousFile.name);
    const b = weekFromFilename(currentFile.name);
    return a !== null && b !== null && a.getTime() > b.getTime();
  }, [previousFile, currentFile]);

  const sameFile =
    previousFile !== null &&
    currentFile !== null &&
    previousFile.name === currentFile.name &&
    previousFile.size === currentFile.size;

  useEffect(() => {
    if (!previousFile || !currentFile) {
      setState({ status: "idle" });
      return;
    }

    let cancelled = false;
    setState({ status: "working" });

    runComparison(previousFile, currentFile)
      .then((outcome) => {
        if (cancelled) return;
        setState({ status: "done", outcome });
        // The zones have done their job; the results are what the page is about now.
        setPickingFiles(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setPickingFiles(true);
        if (error instanceof PipelineDiffError) {
          setState({ status: "error", message: error.message, detail: error.detail });
        } else {
          setState({
            status: "error",
            message: "Something went wrong reading those files.",
            detail: error instanceof Error ? error.message : String(error),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [previousFile, currentFile]);

  const download = async () => {
    if (state.status !== "done") return;
    setSaving(true);
    try {
      const blob = await state.outcome.toBlob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = state.outcome.filename;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setState({
        status: "error",
        message: "The comparison worked, but building the output file failed.",
        detail: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setSaving(false);
    }
  };

  const done = state.status === "done";
  const showZones = pickingFiles || !done;

  const zones = (
    <div className="grid items-stretch gap-3 sm:grid-cols-2">
      <FileDrop
        label="Last week"
        hint="The report you sent out previously"
        file={previousFile}
        onPick={setPreviousFile}
      />
      <FileDrop
        label="This week"
        hint="The report you are about to send"
        file={currentFile}
        onPick={setCurrentFile}
      />
    </div>
  );

  const warnings = (
    <>
      {looksSwapped ? (
        <Callout tone="warn" title="These look like they are in the wrong order.">
          The file in <strong className="font-medium">Last week</strong> is dated later than the
          one in <strong className="font-medium">This week</strong>, which would report every
          change backwards. Swap them if that is not deliberate.
        </Callout>
      ) : null}
      {sameFile ? (
        <Callout tone="warn" title="Both zones have the same file.">
          Nothing will show as changed until two different weeks are loaded.
        </Callout>
      ) : null}
      {state.status === "error" ? (
        <Callout tone="error" title={state.message}>
          {state.detail}
        </Callout>
      ) : null}
    </>
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-hairline bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center justify-between px-6 lg:px-8">
          <h1 className="flex items-center gap-2.5 font-display text-[13px] font-semibold tracking-tight text-ink">
            <Brand />
            Pipeline Diff
          </h1>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-6 pb-12 pt-8 lg:px-8">
        {!done ? (
          // Before a comparison there is nothing to fill a wide page with, so the intro keeps a
          // comfortable reading width rather than stretching to the edges.
          <div className="mx-auto max-w-2xl">
            <div className="mb-6">
              <h2 className="font-display text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-ink">
                Compare two weeks
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Every key date that moved gets marked in red, with a summary sheet to review
                before it goes out.
              </p>
            </div>

            {zones}
            {warnings}

            {state.status === "working" ? (
              <p className="py-8 text-center text-sm text-muted">Comparing&hellip;</p>
            ) : null}

            {!previousFile && !currentFile ? (
              <p className="mt-4 text-xs text-faint">
                Both files stay on this machine. Nothing is uploaded.
              </p>
            ) : null}
          </div>
        ) : (
          <div className="lg:grid lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start lg:gap-6">
            <aside className="mb-4 lg:sticky lg:top-[4.5rem] lg:mb-0">
              {previousFile && currentFile ? (
                <SummaryPanel
                  previousFile={previousFile}
                  currentFile={currentFile}
                  diff={state.outcome.diff}
                  filesVisible={pickingFiles}
                  onToggleFiles={() => setPickingFiles((open) => !open)}
                  filename={state.outcome.filename}
                  onDownload={download}
                  saving={saving}
                />
              ) : null}
            </aside>

            <div className="min-w-0">
              {showZones ? <div className="mb-4">{zones}</div> : null}
              {warnings}
              <Results diff={state.outcome.diff} />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function Callout({
  tone, title, children,
}: {
  tone: "warn" | "error";
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={`mt-3 rounded-xl border px-4 py-3 ${
        tone === "error" ? "border-mark/40 bg-mark-soft" : "border-line bg-sunken"
      }`}
    >
      <p className={`text-sm font-medium ${tone === "error" ? "text-mark" : "text-ink"}`}>
        {title}
      </p>
      {children ? <p className="mt-1 text-xs leading-relaxed text-muted">{children}</p> : null}
    </div>
  );
}
