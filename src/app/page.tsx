"use client";

import { useEffect, useMemo, useState } from "react";
import { FileDrop } from "@/components/FileDrop";
import { Results } from "@/components/Results";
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
        if (!cancelled) setState({ status: "done", outcome });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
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

  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8 sm:py-16">
      <header className="mb-7 flex items-start justify-between gap-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Pipeline Diff</h1>
          <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">
            Drop in last week&rsquo;s report and this week&rsquo;s. Every key date that moved gets
            marked in red, with a summary sheet to review before it goes out.
          </p>
        </div>
        <ThemeToggle />
      </header>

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

      {looksSwapped ? (
        <Callout tone="warn" title="These look like they are in the wrong order.">
          The file in <strong className="font-medium">Last week</strong> is dated later than the one
          in <strong className="font-medium">This week</strong>, which would report every change
          backwards. Swap them if that is not deliberate.
        </Callout>
      ) : null}

      {sameFile ? (
        <Callout tone="warn" title="Both zones have the same file.">
          Nothing will show as changed until two different weeks are loaded.
        </Callout>
      ) : null}

      <div className="mt-4">
        {state.status === "idle" && !previousFile && !currentFile ? (
          <p className="py-6 text-center text-xs text-faint">
            Both files stay on this machine. Nothing is uploaded.
          </p>
        ) : null}

        {state.status === "working" ? (
          <p className="py-6 text-center text-sm text-muted">Comparing&hellip;</p>
        ) : null}

        {state.status === "error" ? (
          <Callout tone="error" title={state.message}>
            {state.detail}
          </Callout>
        ) : null}

        {state.status === "done" ? (
          <div className="space-y-4">
            <Results diff={state.outcome.diff} />

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-2xl border border-hairline bg-sunken px-4 py-3.5">
              <span className="min-w-0 flex-1 break-all text-xs leading-relaxed text-muted">
                {state.outcome.filename}
              </span>
              <button
                type="button"
                onClick={download}
                disabled={saving}
                className="shrink-0 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-white shadow-card transition-opacity hover:opacity-90 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
                style={{ ["--tw-ring-offset-color" as string]: "var(--sunken)" }}
              >
                {saving ? "Building the file…" : "Download marked workbook"}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </main>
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
        tone === "error" ? "border-mark/40 bg-mark-soft" : "border-hairline bg-sunken"
      }`}
    >
      <p className={`text-sm font-medium ${tone === "error" ? "text-mark" : "text-ink"}`}>
        {title}
      </p>
      {children ? <p className="mt-1 text-xs leading-relaxed text-muted">{children}</p> : null}
    </div>
  );
}
