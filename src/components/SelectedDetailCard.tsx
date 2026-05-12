import { useMemo } from "react";
import type { Run, ZoneThresholds } from "../types";
import { ZONE_COLORS } from "../types";
import {
  formatDateShort,
  formatDuration,
  timeInZoneForRun,
} from "../lib/metrics";
import {
  distanceInUnits,
  distanceLabel,
  formatPace,
  type Units,
} from "../lib/units";

type ZoneNum = 1 | 2 | 3 | 4 | 5;
const ZONES: ZoneNum[] = [1, 2, 3, 4, 5];

interface RunSelection {
  kind: "run";
  run: Run;
}

interface WeekSelection {
  kind: "week";
  week: string; // Monday YYYY-MM-DD
  runs: Run[];
}

export type Selection = RunSelection | WeekSelection;

interface Props {
  selection: Selection;
  thresholds: ZoneThresholds;
  units: Units;
  onSelectRun: (runId: string) => void;
  onClear: () => void;
}

export function SelectedDetailCard({
  selection,
  thresholds,
  units,
  onSelectRun,
  onClear,
}: Props) {
  return (
    <div className="card mb-4 border-blue-300 dark:border-blue-700">
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="text-sm font-semibold text-blue-700 dark:text-blue-300">
          {selection.kind === "run"
            ? `Selected run · ${formatDateShort(selection.run.startDate)}`
            : `Week of ${formatDateShort(selection.week)} · ${selection.runs.length} run${selection.runs.length === 1 ? "" : "s"}`}
        </div>
        <button
          onClick={onClear}
          className="text-xs text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
          title="Clear selection"
        >
          ✕ close
        </button>
      </div>
      {selection.kind === "run" ? (
        <RunDetails run={selection.run} thresholds={thresholds} units={units} />
      ) : (
        <WeekDetails
          runs={selection.runs}
          thresholds={thresholds}
          units={units}
          onSelectRun={onSelectRun}
        />
      )}
    </div>
  );
}

function RunDetails({
  run,
  thresholds,
  units,
}: {
  run: Run;
  thresholds: ZoneThresholds;
  units: Units;
}) {
  const distance = distanceInUnits(run.distanceKm, units);
  const unit = distanceLabel(units);
  const tiz = useMemo(
    () => timeInZoneForRun(run, thresholds),
    [run, thresholds],
  );
  const tizTotal = tiz ? ZONES.reduce((s, z) => s + tiz[z], 0) : 0;

  const startDate = new Date(run.startDate);
  const time = startDate.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  const date = startDate.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return (
    <div className="space-y-3 text-sm">
      <div className="text-neutral-600 dark:text-neutral-400">
        {date} at {time}
        {run.isIndoor === true && (
          <span className="ml-2 text-xs px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300">
            indoor
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2">
        <Stat label="Distance" value={`${distance.toFixed(2)} ${unit}`} />
        <Stat label="Duration" value={formatDuration(run.durationSec)} />
        <Stat label="Pace" value={formatPace(run.avgPaceSecPerKm, units)} />
        <Stat
          label="Avg HR"
          value={run.avgHr !== null ? `${run.avgHr} bpm` : "—"}
        />
        <Stat
          label="Max HR"
          value={run.maxHr !== null ? `${run.maxHr} bpm` : "—"}
        />
        <Stat
          label="Cadence"
          value={
            run.avgCadenceSpm !== null
              ? `${Math.round(run.avgCadenceSpm)} spm`
              : "—"
          }
        />
        <Stat
          label="Effort"
          value={run.effortScore !== null ? `${run.effortScore} / 10` : "—"}
        />
        <Stat
          label="Energy"
          value={
            run.energyKcal !== null
              ? `${Math.round(run.energyKcal)} kcal`
              : "—"
          }
        />
      </div>
      {tiz && tizTotal > 0 && (
        <div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 mb-1">
            Time in zone
          </div>
          <div className="flex h-3 rounded overflow-hidden border border-neutral-200 dark:border-neutral-800">
            {ZONES.map((z) => {
              const pct = (tiz[z] / tizTotal) * 100;
              if (pct <= 0) return null;
              return (
                <div
                  key={z}
                  style={{
                    width: `${pct}%`,
                    background: ZONE_COLORS[z],
                  }}
                  title={`Z${z}: ${Math.round(tiz[z] / 60)} min (${pct.toFixed(0)}%)`}
                />
              );
            })}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-xs text-neutral-600 dark:text-neutral-400">
            {ZONES.map((z) => {
              const min = Math.round(tiz[z] / 60);
              if (min <= 0) return null;
              return (
                <span key={z}>
                  <span
                    className="inline-block w-2 h-2 rounded-sm mr-1 align-middle"
                    style={{ background: ZONE_COLORS[z] }}
                  />
                  Z{z}: {min} min
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function WeekDetails({
  runs,
  thresholds,
  units,
  onSelectRun,
}: {
  runs: Run[];
  thresholds: ZoneThresholds;
  units: Units;
  onSelectRun: (runId: string) => void;
}) {
  const unit = distanceLabel(units);
  const totalKm = runs.reduce((s, r) => s + r.distanceKm, 0);
  const totalDist = distanceInUnits(totalKm, units);
  const totalSec = runs.reduce((s, r) => s + r.durationSec, 0);

  // Aggregate weekly time-in-zone for the bar visualisation.
  const tizTotals: Record<ZoneNum, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of runs) {
    const tiz = timeInZoneForRun(r, thresholds);
    if (!tiz) continue;
    for (const z of ZONES) tizTotals[z] += tiz[z];
  }
  const tizSum = ZONES.reduce((s, z) => s + tizTotals[z], 0);

  const sorted = [...runs].sort((a, b) =>
    a.startDate.localeCompare(b.startDate),
  );

  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2">
        <Stat
          label={`Total ${unit}`}
          value={totalDist.toFixed(1)}
        />
        <Stat label="Total time" value={formatDuration(totalSec)} />
        <Stat label="Runs" value={`${runs.length}`} />
        <Stat
          label="Longest"
          value={`${distanceInUnits(Math.max(...runs.map((r) => r.distanceKm)), units).toFixed(1)} ${unit}`}
        />
      </div>
      {tizSum > 0 && (
        <div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400 mb-1">
            Time in zone (week total)
          </div>
          <div className="flex h-3 rounded overflow-hidden border border-neutral-200 dark:border-neutral-800">
            {ZONES.map((z) => {
              const pct = (tizTotals[z] / tizSum) * 100;
              if (pct <= 0) return null;
              return (
                <div
                  key={z}
                  style={{ width: `${pct}%`, background: ZONE_COLORS[z] }}
                  title={`Z${z}: ${Math.round(tizTotals[z] / 60)} min (${pct.toFixed(0)}%)`}
                />
              );
            })}
          </div>
        </div>
      )}
      <div className="max-h-48 overflow-y-auto -mx-1">
        <table className="w-full text-xs">
          <thead className="text-neutral-500 dark:text-neutral-400">
            <tr>
              <th className="text-left font-medium px-1 py-1">Date</th>
              <th className="text-right font-medium px-1 py-1">{unit}</th>
              <th className="text-right font-medium px-1 py-1">Time</th>
              <th className="text-right font-medium px-1 py-1">Pace</th>
              <th className="text-right font-medium px-1 py-1">HR</th>
              <th className="text-right font-medium px-1 py-1">Eff</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr
                key={r.id}
                onClick={() => onSelectRun(r.id)}
                className="cursor-pointer hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <td className="px-1 py-1">{formatDateShort(r.startDate)}</td>
                <td className="text-right px-1 py-1">
                  {distanceInUnits(r.distanceKm, units).toFixed(2)}
                </td>
                <td className="text-right px-1 py-1">
                  {formatDuration(r.durationSec)}
                </td>
                <td className="text-right px-1 py-1">
                  {formatPace(r.avgPaceSecPerKm, units)}
                </td>
                <td className="text-right px-1 py-1">
                  {r.avgHr !== null ? r.avgHr : "—"}
                </td>
                <td className="text-right px-1 py-1">
                  {r.effortScore !== null ? r.effortScore : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-neutral-500 dark:text-neutral-400">
        {label}
      </div>
      <div className="font-medium text-neutral-900 dark:text-neutral-100">
        {value}
      </div>
    </div>
  );
}
