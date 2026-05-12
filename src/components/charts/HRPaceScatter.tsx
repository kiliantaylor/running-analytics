import { useMemo } from "react";
import {
  CartesianGrid,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
  ComposedChart,
} from "recharts";
import type { Run, ZoneThresholds } from "../../types";
import {
  equispacedTicks,
  formatDateShort,
  linearRegression,
  MIN_AEROBIC_DISTANCE_KM,
} from "../../lib/metrics";
import {
  distanceInUnits,
  distanceLabel,
  formatPace,
  paceInUnits,
  paceLabel,
  type Units,
} from "../../lib/units";

interface Props {
  runs: Run[];
  units: Units;
  thresholds: ZoneThresholds;
  selectedRunId?: string | null;
  onSelectRun?: (id: string) => void;
}

export function HRPaceScatter({
  runs,
  units,
  thresholds,
  selectedRunId,
  onSelectRun,
}: Props) {
  // Aerobic filter: prefer Apple's Effort Score (RPE ≤ 6) when any run in
  // the dataset has one. If no runs have an Effort Score (the user hasn't
  // logged them in the Fitness app), fall back to a HR-based criterion —
  // avgHr ≤ midpoint of Z2 ceiling and Z3 ceiling. This is a touch more
  // lenient than "Z2 only" and lets in low-Z3 runs that are still
  // dominantly aerobic in nature.
  const hasAnyEffort = useMemo(
    () => runs.some((r) => r.effortScore !== null),
    [runs],
  );
  const aerobicHrCeiling = (thresholds.z3 + thresholds.z4) / 2;

  const aerobic = useMemo(() => {
    return runs.filter((r) => {
      if (
        r.avgHr === null ||
        r.avgPaceSecPerKm === null ||
        r.distanceKm < MIN_AEROBIC_DISTANCE_KM
      )
        return false;
      if (hasAnyEffort) {
        return r.effortScore !== null && r.effortScore <= 6;
      }
      return r.avgHr <= aerobicHrCeiling;
    });
  }, [runs, hasAnyEffort, aerobicHrCeiling]);

  const basePoints = useMemo(() => {
    if (aerobic.length === 0) return [];
    const minT = new Date(aerobic[0].startDate).getTime();
    const maxT = new Date(
      aerobic[aerobic.length - 1].startDate,
    ).getTime();
    const span = Math.max(1, maxT - minT);
    // Lerp between Tailwind blue-300 (oldest, light) and blue-900 (newest,
    // dark). Higher recency → lower RGB values → darker shade. The previous
    // formula had this inverted, which made the chart look the opposite of
    // what its hint promised.
    const colorFor = (recency: number): string => {
      const r = Math.round(147 + (30 - 147) * recency);
      const g = Math.round(197 + (58 - 197) * recency);
      const b = Math.round(253 + (138 - 253) * recency);
      return `rgb(${r}, ${g}, ${b})`;
    };
    return aerobic.map((r) => {
      const t = new Date(r.startDate).getTime();
      const recency = (t - minT) / span; // 0 oldest, 1 newest
      return {
        x: r.avgHr!,
        // y is the displayed pace value (sec per chosen distance unit).
        y: paceInUnits(r.avgPaceSecPerKm!, units),
        date: r.startDate,
        distance: r.distanceKm,
        avgHr: r.avgHr!,
        pace: r.avgPaceSecPerKm!,
        runId: r.id,
        fill: colorFor(recency),
      };
    });
  }, [aerobic, units]);

  const reg = useMemo(
    () => linearRegression(basePoints.map((p) => ({ x: p.x, y: p.y }))),
    [basePoints],
  );

  // Attach regression Y to each point so Scatter and Line share one dataset.
  // Recharts draws the line in array order, so sort by x.
  const points = useMemo(() => {
    const sorted = [...basePoints].sort((a, b) => a.x - b.x);
    if (!reg) return sorted.map((p) => ({ ...p, regY: null as number | null }));
    return sorted.map((p) => ({
      ...p,
      regY: reg.slope * p.x + reg.intercept,
    }));
  }, [basePoints, reg]);

  const hrTicks = useMemo(() => {
    if (points.length === 0) return [];
    const xs = points.map((p) => p.x);
    return equispacedTicks(Math.min(...xs), Math.max(...xs), 8, 5);
  }, [points]);
  const paceTicks = useMemo(() => {
    if (points.length === 0) return [];
    const ys = points.map((p) => p.y);
    return equispacedTicks(Math.min(...ys), Math.max(...ys), 8, 15);
  }, [points]);

  if (points.length < 3) {
    return (
      <div className="card">
        <div className="chart-title">Aerobic Efficiency (HR vs Pace)</div>
        <div className="chart-hint">
          Need at least 3 aerobic runs with HR and pace data
          {hasAnyEffort
            ? " (Effort ≤ 6)"
            : ` (avg HR ≤ ${Math.round(aerobicHrCeiling)} bpm)`}
          . Currently {points.length}.
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="chart-title">Aerobic Efficiency (HR vs Pace)</div>
      <div className="chart-hint">
        {hasAnyEffort ? (
          <>Easy runs only (Effort Score ≤ 6).</>
        ) : (
          <>
            Easy runs only — no Effort Scores logged, so filtering by avg HR
            ≤ {Math.round(aerobicHrCeiling)} bpm (midpoint of Z2 ceiling and
            Z3 ceiling).
          </>
        )}{" "}
        Newer points are darker.
        {reg && (
          <span className="ml-1">
            R² = {reg.r2.toFixed(2)}, slope = {reg.slope.toFixed(2)} s
            {paceLabel(units)} per bpm.
          </span>
        )}
      </div>
      <div className="h-72 mt-3">
        <ResponsiveContainer>
          <ComposedChart
            data={points}
            margin={{ top: 8, right: 16, bottom: 28, left: 8 }}
          >
            <CartesianGrid stroke="currentColor" strokeOpacity={0.08} />
            <XAxis
              type="number"
              dataKey="x"
              name="Avg HR"
              domain={
                hrTicks.length > 0
                  ? [hrTicks[0], hrTicks[hrTicks.length - 1]]
                  : ["dataMin - 5", "dataMax + 5"]
              }
              ticks={hrTicks.length > 0 ? hrTicks : undefined}
              label={{
                value: "Average HR (bpm)",
                position: "insideBottom",
                offset: -16,
                fontSize: 11,
              }}
              tick={{ fontSize: 11 }}
              tickFormatter={(v: number) => `${Math.round(v)}`}
              allowDecimals={false}
            />
            <YAxis
              type="number"
              dataKey="y"
              name="Pace"
              reversed
              // y is already in display units (sec / chosen distance), so we
              // pass "metric" to formatPace to avoid a double conversion.
              tickFormatter={(v) => formatPace(v, "metric").replace(
                "/km",
                paceLabel(units),
              )}
              domain={
                paceTicks.length > 0
                  ? [paceTicks[0], paceTicks[paceTicks.length - 1]]
                  : ["dataMin - 30", "dataMax + 30"]
              }
              ticks={paceTicks.length > 0 ? paceTicks : undefined}
              tick={{ fontSize: 11 }}
              width={70}
            />
            <Tooltip
              cursor={{ strokeDasharray: "3 3" }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as (typeof points)[number];
                return (
                  <div className="rounded bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 px-2 py-1 text-xs shadow">
                    <div className="font-medium">
                      {formatDateShort(p.date)}
                    </div>
                    <div>
                      {distanceInUnits(p.distance, units).toFixed(1)}{" "}
                      {distanceLabel(units)}
                    </div>
                    <div>{Math.round(p.avgHr)} bpm avg</div>
                    <div>{formatPace(p.pace, units)}</div>
                  </div>
                );
              }}
            />
            <Scatter
              dataKey="y"
              onClick={(d: { runId?: string }) => {
                if (d?.runId && onSelectRun) onSelectRun(d.runId);
              }}
              cursor={onSelectRun ? "pointer" : undefined}
              shape={(props: {
                cx?: number;
                cy?: number;
                payload?: { fill: string; runId: string };
              }) => {
                const { cx, cy, payload } = props;
                if (cx === undefined || cy === undefined || !payload)
                  return <g />;
                const isSelected = payload.runId === selectedRunId;
                if (!isSelected) {
                  return (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={4}
                      fill={payload.fill}
                      fillOpacity={0.8}
                    />
                  );
                }
                // Selected: larger, with a white ring and a thin black
                // outer border for contrast on any background. Stacked
                // filled circles give a crisp two-tone outline.
                return (
                  <g>
                    <circle cx={cx} cy={cy} r={7} fill="black" />
                    <circle cx={cx} cy={cy} r={6} fill="white" />
                    <circle cx={cx} cy={cy} r={5} fill={payload.fill} />
                  </g>
                );
              }}
            />
            {reg && (
              <Line
                dataKey="regY"
                stroke="#ef4444"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
                legendType="none"
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
