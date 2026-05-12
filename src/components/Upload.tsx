import { useCallback, useRef, useState } from "react";
import type { ParseResult, ZoneThresholds } from "../types";
import { parseHealthXml, type ProgressUpdate } from "../lib/parser";
import { parseStravaCsv } from "../lib/strava";
import { mergeParseResults } from "../lib/merge";
import { PrivacyNotice } from "./PrivacyNotice";

interface Props {
  thresholds: ZoneThresholds;
  onParsed: (result: ParseResult) => void;
}

type SlotKey = "apple" | "strava";

interface SlotState {
  result: ParseResult | null;
  progress: ProgressUpdate | null;
  error: string | null;
}

const EMPTY_SLOT: SlotState = {
  result: null,
  progress: null,
  error: null,
};

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function detectSlot(file: File): SlotKey | null {
  const name = file.name.toLowerCase();
  if (name.endsWith(".xml")) return "apple";
  if (name.endsWith(".csv")) return "strava";
  return null;
}

export function Upload({ thresholds, onParsed }: Props) {
  const [apple, setApple] = useState<SlotState>(EMPTY_SLOT);
  const [strava, setStrava] = useState<SlotState>(EMPTY_SLOT);

  const setSlot = (key: SlotKey, next: SlotState) => {
    if (key === "apple") setApple(next);
    else setStrava(next);
  };

  const parseInto = useCallback(
    async (key: SlotKey, file: File) => {
      setSlot(key, { result: null, progress: null, error: null });
      const onProgress = (u: ProgressUpdate) =>
        setSlot(key, { result: null, progress: u, error: null });
      onProgress({
        fraction: 0,
        bytesProcessed: 0,
        totalBytes: file.size,
        runsFound: 0,
      });
      try {
        const parser = key === "apple" ? parseHealthXml : parseStravaCsv;
        const result = await parser(file, thresholds, onProgress);
        console.log(
          `[running-analytics] ${key}: parsed ${result.runs.length} runs in ${Math.round(
            result.parseDurationMs,
          )}ms`,
        );
        setSlot(key, { result, progress: null, error: null });
      } catch (e) {
        console.error(e);
        setSlot(key, {
          result: null,
          progress: null,
          error: e instanceof Error ? e.message : "Failed to parse file.",
        });
      }
    },
    [thresholds],
  );

  // Accept files dropped anywhere on the page and route by extension.
  const ingestFiles = useCallback(
    (files: File[]) => {
      for (const f of files) {
        const slot = detectSlot(f);
        if (slot === null) {
          // Show error on whichever slot is currently empty; default to Apple.
          const target: SlotKey =
            apple.result || apple.progress ? "strava" : "apple";
          setSlot(target, {
            result: null,
            progress: null,
            error: `${f.name}: unrecognized file type. Use export.xml or activities.csv.`,
          });
          continue;
        }
        parseInto(slot, f);
      }
    },
    [apple, parseInto],
  );

  const handleContinue = () => {
    if (!apple.result && !strava.result) return;
    if (apple.result && strava.result) {
      onParsed(mergeParseResults(strava.result, apple.result));
    } else {
      onParsed((strava.result ?? apple.result)!);
    }
  };

  const continueLabel =
    apple.result && strava.result
      ? "Continue with combined data"
      : strava.result
        ? "Continue with Strava only"
        : apple.result
          ? "Continue with Apple Health only"
          : "Continue";

  const canContinue = !!(apple.result || strava.result);
  const anyProgress = !!(apple.progress || strava.progress);

  return (
    <div className="max-w-2xl mx-auto py-12 px-6">
      <h1 className="text-3xl font-bold mb-2">Running Analytics</h1>
      <p className="text-neutral-600 dark:text-neutral-400 mb-6">
        Custom analytics for your runs — aerobic efficiency, training load,
        zone distribution, and more. Upload one source or both: when both are
        provided, Strava data takes precedence and Apple Health fills any
        missing fields and contributes VO₂max.
      </p>

      <FileSlot
        title="Apple Health"
        description="Best fidelity — per-second HR, Apple Watch zone scores, VO₂max, Effort scores."
        accept=".xml"
        filename="export.xml"
        accent="blue"
        state={apple}
        onFile={(f) => parseInto("apple", f)}
        onClear={() => setApple(EMPTY_SLOT)}
      />
      <details className="mb-4 -mt-1">
        <summary className="text-xs text-neutral-500 dark:text-neutral-400 cursor-pointer hover:text-neutral-700 dark:hover:text-neutral-300">
          How to export from Apple Health
        </summary>
        <ol className="text-xs text-neutral-600 dark:text-neutral-400 space-y-1 list-decimal pl-5 mt-2">
          <li>Open the Health app on your iPhone.</li>
          <li>Tap your profile photo (top-right).</li>
          <li>Scroll to the bottom and tap “Export All Health Data”.</li>
          <li>
            AirDrop the resulting <code>.zip</code> to this device, unzip, and
            drop <code>export.xml</code> into the slot above.
          </li>
        </ol>
      </details>

      <FileSlot
        title="Strava"
        description="Works without an iOS device. One row per activity — coarser HR data, no VO₂max."
        accept=".csv"
        filename="activities.csv"
        accent="orange"
        state={strava}
        onFile={(f) => parseInto("strava", f)}
        onClear={() => setStrava(EMPTY_SLOT)}
      />
      <details className="mb-6 -mt-1">
        <summary className="text-xs text-neutral-500 dark:text-neutral-400 cursor-pointer hover:text-neutral-700 dark:hover:text-neutral-300">
          How to export from Strava
        </summary>
        <ol className="text-xs text-neutral-600 dark:text-neutral-400 space-y-1 list-decimal pl-5 mt-2">
          <li>Sign in at strava.com on a desktop browser.</li>
          <li>
            Go to Settings → My Account → Download or Delete Your Account.
          </li>
          <li>
            Click Get Started → Request Archive. Strava emails you a
            download link, usually within an hour.
          </li>
          <li>
            Unzip the archive and drop <code>activities.csv</code> into the
            slot above.
          </li>
        </ol>
      </details>

      <DropAnywhere onFiles={ingestFiles} />

      <button
        onClick={handleContinue}
        disabled={!canContinue || anyProgress}
        className="w-full py-3 rounded-lg bg-blue-500 text-white font-medium disabled:opacity-40 disabled:cursor-not-allowed hover:bg-blue-600 transition-colors"
      >
        {continueLabel}
      </button>

      <PrivacyNotice className="mt-6" />
    </div>
  );

  // ----- Inline subcomponents -----

  function FileSlot({
    title,
    description,
    accept,
    filename,
    accent,
    state,
    onFile,
    onClear,
  }: {
    title: string;
    description: string;
    accept: string;
    filename: string;
    accent: "blue" | "orange";
    state: SlotState;
    onFile: (f: File) => void;
    onClear: () => void;
  }) {
    const [dragOver, setDragOver] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const accentBorder =
      accent === "blue"
        ? "border-blue-500 bg-blue-50 dark:bg-blue-950/30"
        : "border-orange-500 bg-orange-50 dark:bg-orange-950/30";

    const isParsed = !!state.result;
    const isParsing = !!state.progress;

    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) onFile(f);
        }}
        className={`card mb-3 transition-colors ${
          dragOver ? accentBorder : ""
        } ${isParsed ? "border-green-500 dark:border-green-700" : ""}`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-semibold">{title}</h3>
              {isParsed && (
                <span className="text-xs font-medium text-green-700 dark:text-green-400">
                  ✓ parsed
                </span>
              )}
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              {description}
            </p>

            {state.error && (
              <div className="mt-2 text-xs text-red-600 dark:text-red-400">
                {state.error}
              </div>
            )}

            {isParsing && state.progress && (
              <div className="mt-3">
                <div className="w-full h-1.5 bg-neutral-200 dark:bg-neutral-800 rounded overflow-hidden">
                  <div
                    className={
                      accent === "blue"
                        ? "h-full bg-blue-500 transition-all"
                        : "h-full bg-orange-500 transition-all"
                    }
                    style={{ width: `${state.progress.fraction * 100}%` }}
                  />
                </div>
                <div className="text-xs text-neutral-500 mt-1">
                  {Math.round(state.progress.fraction * 100)}% ·{" "}
                  {formatBytes(state.progress.bytesProcessed)} of{" "}
                  {formatBytes(state.progress.totalBytes)} ·{" "}
                  {state.progress.runsFound} runs found
                </div>
              </div>
            )}

            {isParsed && state.result && (
              <div className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                {state.result.fileName} · {state.result.runs.length} runs
                {state.result.vo2max.length > 0 && (
                  <> · {state.result.vo2max.length} VO₂max samples</>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1 shrink-0">
            <input
              ref={inputRef}
              type="file"
              accept={accept}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFile(f);
                e.target.value = ""; // allow re-selecting the same file
              }}
            />
            <button
              onClick={() => inputRef.current?.click()}
              disabled={isParsing}
              className="text-xs px-3 py-1 rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 disabled:opacity-40"
            >
              {isParsed ? "Replace" : `Choose ${filename}`}
            </button>
            {isParsed && (
              <button
                onClick={onClear}
                className="text-xs text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
              >
                Remove
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}

// Page-level dropzone hint so users can drop both files at once anywhere on
// the upload page. Files are routed to the matching slot by extension.
function DropAnywhere({ onFiles }: { onFiles: (files: File[]) => void }) {
  const [dragOver, setDragOver] = useState(false);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length > 0) onFiles(files);
      }}
      className={`mb-4 rounded-lg border border-dashed text-center text-xs px-3 py-2 transition-colors ${
        dragOver
          ? "border-blue-500 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300"
          : "border-neutral-300 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400"
      }`}
    >
      …or drop both files here at once.
    </div>
  );
}
