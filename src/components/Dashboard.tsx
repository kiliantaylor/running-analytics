import { useMemo, useState } from "react";
import type { ParseResult, ZoneThresholds } from "../types";
import {
  filterRunsByDateRange,
  formatDateShort,
  formatDuration,
} from "../lib/metrics";
import {
  distanceInUnits,
  distanceLabel,
  type Units,
} from "../lib/units";
import { DateRangeFilter } from "./DateRangeFilter";
import { ZoneSettings } from "./ZoneSettings";
import { PrivacyNotice } from "./PrivacyNotice";
import { SelectedDetailCard, type Selection } from "./SelectedDetailCard";
import { weekKey } from "../lib/metrics";
import { HRPaceScatter } from "./charts/HRPaceScatter";
import { WeeklyMileageMonotony } from "./charts/WeeklyMileageMonotony";
import { TimeInZoneOverTime } from "./charts/TimeInZoneOverTime";
import { PaceCadence } from "./charts/PaceCadence";
import { ACWRChart } from "./charts/ACWRChart";
import { VO2MaxChart } from "./charts/VO2MaxChart";
import { RunningEconomy } from "./charts/RunningEconomy";
import { LongRunProgression } from "./charts/LongRunProgression";

interface Props {
  parseResult: ParseResult;
  thresholds: ZoneThresholds;
  onThresholdsChange: (t: ZoneThresholds) => void;
  units: Units;
  onUnitsChange: (u: Units) => void;
  excludeIndoor: boolean;
  onExcludeIndoorChange: (v: boolean) => void;
  onReset: () => void;
}

export function Dashboard({
  parseResult,
  thresholds,
  onThresholdsChange,
  units,
  onUnitsChange,
  excludeIndoor,
  onExcludeIndoorChange,
  onReset,
}: Props) {
  const { runs, vo2max } = parseResult;
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  // Click selection: a specific run, or a week (with its runs). Clicking
  // anywhere on a chart updates this; the SelectedDetailCard renders it.
  const [selection, setSelection] = useState<Selection | null>(null);

  const minIso = runs[0]?.startDate.slice(0, 10) ?? "";
  const maxIso =
    runs[runs.length - 1]?.startDate.slice(0, 10) ?? minIso;

  // Always exclude likely walks/run+walk sessions: avg cadence < 140 spm is
  // below typical jogging cadence. Null cadence (unknown) is kept so older
  // workouts without cadence tracking aren't silently dropped.
  const isLikelyWalk = (r: { avgCadenceSpm: number | null }) =>
    r.avgCadenceSpm !== null && r.avgCadenceSpm < 140;

  const filteredRuns = useMemo(() => {
    const inRange = filterRunsByDateRange(runs, from, to);
    return inRange.filter((r) => {
      if (excludeIndoor && r.isIndoor === true) return false;
      if (isLikelyWalk(r)) return false;
      return true;
    });
  }, [runs, from, to, excludeIndoor]);

  const indoorCount = useMemo(
    () =>
      filterRunsByDateRange(runs, from, to).filter(
        (r) => r.isIndoor === true && !isLikelyWalk(r),
      ).length,
    [runs, from, to],
  );
  const walkExcludedCount = useMemo(
    () => filterRunsByDateRange(runs, from, to).filter(isLikelyWalk).length,
    [runs, from, to],
  );

  const filteredVO2 = useMemo(() => {
    if (!from && !to) return vo2max;
    return vo2max.filter((s) => {
      const d = s.date.slice(0, 10);
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    });
  }, [vo2max, from, to]);

  const summary = useMemo(() => {
    const totalKm = filteredRuns.reduce((s, r) => s + r.distanceKm, 0);
    const totalSec = filteredRuns.reduce((s, r) => s + r.durationSec, 0);
    return {
      runs: filteredRuns.length,
      totalKm,
      totalSec,
    };
  }, [filteredRuns]);

  const zoneSourceSummary = useMemo(() => {
    const out = { samples: 0, "avg-hr": 0, none: 0 };
    for (const r of filteredRuns) out[r.zoneSource]++;
    return out;
  }, [filteredRuns]);

  const aerobicCount = filteredRuns.filter(
    (r) => r.effortScore !== null && r.effortScore <= 6,
  ).length;
  const noEffortCount = filteredRuns.filter(
    (r) => r.effortScore === null,
  ).length;

  if (runs.length === 0) {
    return (
      <div className="max-w-2xl mx-auto py-12 px-6 text-center">
        <h2 className="text-xl font-semibold mb-2">No running workouts found</h2>
        <p className="text-neutral-600 dark:text-neutral-400 mb-4">
          The export was parsed but contained no running workouts. If you
          expected runs to be present, double-check that the export.xml is
          recent and includes the workout types you wanted.
        </p>
        <button
          onClick={onReset}
          className="px-3 py-1 rounded border border-neutral-300 dark:border-neutral-700"
        >
          Upload a different file
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto py-6 px-4 sm:px-6">
      <header className="mb-6 flex flex-wrap items-end gap-4 justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2 flex-wrap">
            Running Analytics
            {(parseResult.source === "strava" ||
              parseResult.source === "combined") && (
              <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950 text-orange-700 dark:text-orange-300">
                Strava
              </span>
            )}
            {(parseResult.source === "apple-health" ||
              parseResult.source === "combined") && (
              <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                Apple Health
              </span>
            )}
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            {parseResult.fileName} · parsed{" "}
            {formatDateShort(parseResult.parsedAt)} · {runs.length} runs from{" "}
            {formatDateShort(minIso)} to {formatDateShort(maxIso)}
          </p>
        </div>
        <button
          onClick={onReset}
          className="text-sm text-neutral-500 dark:text-neutral-400 hover:underline"
        >
          Upload new files
        </button>
      </header>

      {parseResult.source === "strava" && (
        <div className="mb-4 rounded-lg border border-orange-200 dark:border-orange-900 bg-orange-50 dark:bg-orange-950/40 px-3 py-2 text-xs text-orange-800 dark:text-orange-300">
          <strong>Strava-only caveats:</strong> time-in-zone is classified by
          each run&rsquo;s average HR (no per-second streams in the CSV), so
          the box plot is coarser than with Apple Health. VO₂max isn&rsquo;t
          available. Effort scores come from your Perceived Exertion entries
          when present. Add an Apple Health export on top to fill these gaps.
        </div>
      )}

      {parseResult.source === "combined" && (
        <div className="mb-4 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
          <strong>Combined sources:</strong> Strava values take precedence per
          field, with one exception — time-in-zone uses Apple Health&rsquo;s
          per-second data when available since it&rsquo;s strictly more
          precise than Strava&rsquo;s avg-HR classification. Apple Health also
          contributes VO₂max and fills any other fields Strava lacks.
        </div>
      )}

      <div className="card mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <DateRangeFilter
          fromIso={from}
          toIso={to}
          minIso={minIso}
          maxIso={maxIso}
          onChange={(f, t) => {
            setFrom(f);
            setTo(t);
          }}
        />
        <div className="text-neutral-600 dark:text-neutral-400">
          <span className="font-medium text-neutral-900 dark:text-neutral-100">
            {summary.runs}
          </span>{" "}
          runs ·{" "}
          <span className="font-medium text-neutral-900 dark:text-neutral-100">
            {distanceInUnits(summary.totalKm, units).toFixed(1)}{" "}
            {distanceLabel(units)}
          </span>{" "}
          ·{" "}
          <span className="font-medium text-neutral-900 dark:text-neutral-100">
            {formatDuration(summary.totalSec)}
          </span>{" "}
          · {aerobicCount} aerobic
          {noEffortCount > 0 && (
            <span className="text-amber-600 dark:text-amber-400">
              {" "}
              ({noEffortCount} missing Effort)
            </span>
          )}
          {walkExcludedCount > 0 && (
            <span className="text-neutral-500">
              {" "}
              · {walkExcludedCount} irregular run
              {walkExcludedCount === 1 ? "" : "s"} (cadence &lt; 140 spm)
              excluded
            </span>
          )}
        </div>
        <label className="ml-auto flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={excludeIndoor}
            onChange={(e) => onExcludeIndoorChange(e.target.checked)}
            className="rounded border-neutral-300 dark:border-neutral-700"
          />
          Exclude indoor runs
          {indoorCount > 0 && (
            <span className="text-neutral-500">({indoorCount})</span>
          )}
        </label>
        <div className="flex text-xs rounded border border-neutral-300 dark:border-neutral-700 overflow-hidden">
          <button
            onClick={() => onUnitsChange("metric")}
            className={`px-2 py-1 ${
              units === "metric"
                ? "bg-neutral-200 dark:bg-neutral-700"
                : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
            }`}
          >
            km
          </button>
          <button
            onClick={() => onUnitsChange("imperial")}
            className={`px-2 py-1 ${
              units === "imperial"
                ? "bg-neutral-200 dark:bg-neutral-700"
                : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
            }`}
          >
            mi
          </button>
        </div>
      </div>

      <div className="card mb-4">
        <ZoneSettings
          thresholds={thresholds}
          zoneSourceSummary={zoneSourceSummary}
          profile={parseResult.profile}
          onSave={onThresholdsChange}
        />
      </div>

      {selection && (
        <SelectedDetailCard
          selection={selection}
          thresholds={thresholds}
          units={units}
          onSelectRun={(id) => {
            const r = filteredRuns.find((x) => x.id === id);
            if (r) setSelection({ kind: "run", run: r });
          }}
          onClear={() => setSelection(null)}
        />
      )}

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <HRPaceScatter
          runs={filteredRuns}
          units={units}
          thresholds={thresholds}
          selectedRunId={
            selection?.kind === "run" ? selection.run.id : null
          }
          onSelectRun={(id) => {
            const r = filteredRuns.find((x) => x.id === id);
            if (r) setSelection({ kind: "run", run: r });
          }}
        />
        <WeeklyMileageMonotony
          runs={filteredRuns}
          units={units}
          selectedWeek={
            selection?.kind === "week" ? selection.week : null
          }
          onSelectWeek={(wk) => {
            const wkRuns = filteredRuns.filter(
              (r) => weekKey(r.startDate) === wk,
            );
            if (wkRuns.length > 0)
              setSelection({ kind: "week", week: wk, runs: wkRuns });
          }}
        />
        <TimeInZoneOverTime
          runs={filteredRuns}
          thresholds={thresholds}
          selectedWeek={
            selection?.kind === "week" ? selection.week : null
          }
          onSelectWeek={(wk) => {
            const wkRuns = filteredRuns.filter(
              (r) => weekKey(r.startDate) === wk,
            );
            if (wkRuns.length > 0)
              setSelection({ kind: "week", week: wk, runs: wkRuns });
          }}
        />
        <PaceCadence
          runs={filteredRuns}
          units={units}
          selectedRunId={
            selection?.kind === "run" ? selection.run.id : null
          }
          onSelectRun={(id) => {
            const r = filteredRuns.find((x) => x.id === id);
            if (r) setSelection({ kind: "run", run: r });
          }}
        />
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
        <ACWRChart runs={filteredRuns} units={units} />
        <VO2MaxChart samples={filteredVO2} profile={parseResult.profile} />
        <RunningEconomy
          runs={filteredRuns}
          selectedRunId={
            selection?.kind === "run" ? selection.run.id : null
          }
          onSelectRun={(id) => {
            const r = filteredRuns.find((x) => x.id === id);
            if (r) setSelection({ kind: "run", run: r });
          }}
        />
        <LongRunProgression
          runs={filteredRuns}
          units={units}
          selectedWeek={
            selection?.kind === "week" ? selection.week : null
          }
          onSelectWeek={(wk) => {
            const wkRuns = filteredRuns.filter(
              (r) => weekKey(r.startDate) === wk,
            );
            if (wkRuns.length > 0)
              setSelection({ kind: "week", week: wk, runs: wkRuns });
          }}
        />
      </section>

      <footer className="mt-8">
        <PrivacyNotice />
      </footer>
    </div>
  );
}
