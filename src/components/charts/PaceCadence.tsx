import { useMemo } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Run } from "../../types";
import {
  equispacedTicks,
  formatDateShort,
  MIN_AEROBIC_DISTANCE_KM,
  rollingWeightedAverage,
} from "../../lib/metrics";
import {
  formatPace,
  paceInUnits,
  paceLabel,
  type Units,
} from "../../lib/units";

interface Props {
  runs: Run[];
  units: Units;
  selectedRunId?: string | null;
  onSelectRun?: (id: string) => void;
}

export function PaceCadence({
  runs,
  units,
  selectedRunId,
  onSelectRun,
}: Props) {
  const data = useMemo(() => {
    const eligible = runs.filter(
      (r) =>
        r.avgPaceSecPerKm !== null &&
        r.avgCadenceSpm !== null &&
        r.distanceKm >= MIN_AEROBIC_DISTANCE_KM,
    );
    // Weight by distance so a short fast run with high cadence doesn't
    // pull the rolling line up to the same degree as a long steady run.
    const paceRoll = rollingWeightedAverage(
      eligible,
      8,
      (r) => r.avgPaceSecPerKm,
      (r) => r.distanceKm,
    );
    const cadRoll = rollingWeightedAverage(
      eligible,
      8,
      (r) => r.avgCadenceSpm,
      (r) => r.distanceKm,
    );
    return eligible.map((r, i) => ({
      t: new Date(r.startDate).getTime(),
      date: r.startDate,
      runId: r.id,
      // Plot in display units so the y-axis scales to the chosen pace unit.
      pace: paceInUnits(r.avgPaceSecPerKm!, units),
      paceMetric: r.avgPaceSecPerKm,
      cadence: r.avgCadenceSpm,
      paceAvg:
        paceRoll[i] !== null ? paceInUnits(paceRoll[i]!, units) : null,
      cadenceAvg: cadRoll[i],
    }));
  }, [runs, units]);

  const paceTicks = useMemo(() => {
    if (data.length === 0) return [];
    const vs = data.map((d) => d.pace as number);
    return equispacedTicks(Math.min(...vs), Math.max(...vs), 8, 15);
  }, [data]);
  const cadTicks = useMemo(() => {
    if (data.length === 0) return [];
    const vs = data
      .map((d) => d.cadence)
      .filter((v): v is number => v !== null);
    if (vs.length === 0) return [];
    return equispacedTicks(Math.min(...vs), Math.max(...vs), 7, 5);
  }, [data]);

  if (data.length === 0) {
    return (
      <div className="card">
        <div className="chart-title">Pace & Cadence Over Time</div>
        <div className="chart-hint">
          No runs with both pace and cadence available in this range.
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="chart-title">Pace & Cadence Over Time</div>
      <div className="chart-hint">
        Each point is one run; lines are 8-run rolling averages weighted by
        distance. Pace axis is inverted so faster runs sit higher.
      </div>
      <div className="h-72 mt-3">
        <ResponsiveContainer>
          <ComposedChart
            data={data}
            margin={{ top: 8, right: 16, bottom: 28, left: 8 }}
          >
            <CartesianGrid stroke="currentColor" strokeOpacity={0.08} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              tickFormatter={(t) => formatDateShort(new Date(t).toISOString())}
              tick={{ fontSize: 10 }}
              minTickGap={32}
            />
            <YAxis
              yAxisId="pace"
              reversed
              tickFormatter={(v) =>
                formatPace(v, "metric").replace("/km", paceLabel(units))
              }
              tick={{ fontSize: 11 }}
              width={70}
              domain={
                paceTicks.length > 0
                  ? [paceTicks[0], paceTicks[paceTicks.length - 1]]
                  : [
                      (min: number) => Math.max(0, min - 30),
                      (max: number) => max + 30,
                    ]
              }
              ticks={paceTicks.length > 0 ? paceTicks : undefined}
              allowDecimals={false}
            />
            <YAxis
              yAxisId="cad"
              orientation="right"
              tick={{ fontSize: 11 }}
              domain={
                cadTicks.length > 0
                  ? [cadTicks[0], cadTicks[cadTicks.length - 1]]
                  : [
                      (min: number) => Math.max(0, min - 5),
                      (max: number) => max + 5,
                    ]
              }
              ticks={cadTicks.length > 0 ? cadTicks : undefined}
              tickFormatter={(v: number) => `${Math.round(v)}`}
              allowDecimals={false}
              label={{
                value: "spm",
                angle: 90,
                position: "insideRight",
                fontSize: 11,
              }}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as (typeof data)[number];
                return (
                  <div className="rounded bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 px-2 py-1 text-xs shadow">
                    <div className="font-medium">
                      {formatDateShort(p.date)}
                    </div>
                    <div>Pace {formatPace(p.paceMetric, units)}</div>
                    <div>{Math.round(p.cadence ?? 0)} spm</div>
                  </div>
                );
              }}
            />
            <Scatter
              yAxisId="pace"
              dataKey="pace"
              fill="#3b82f6"
              fillOpacity={0.4}
              name="Pace"
              cursor={onSelectRun ? "pointer" : undefined}
              onClick={(d: { runId?: string }) => {
                if (d?.runId && onSelectRun) onSelectRun(d.runId);
              }}
              shape={(props: {
                cx?: number;
                cy?: number;
                payload?: { runId: string };
              }) => {
                const { cx, cy, payload } = props;
                if (cx === undefined || cy === undefined || !payload)
                  return <g />;
                const sel = payload.runId === selectedRunId;
                if (!sel) {
                  return (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={3.5}
                      fill="#3b82f6"
                      fillOpacity={0.4}
                    />
                  );
                }
                return (
                  <g>
                    <circle cx={cx} cy={cy} r={6.5} fill="black" />
                    <circle cx={cx} cy={cy} r={5.5} fill="white" />
                    <circle cx={cx} cy={cy} r={4.5} fill="#3b82f6" />
                  </g>
                );
              }}
            />
            <Scatter
              yAxisId="cad"
              dataKey="cadence"
              fill="#10b981"
              fillOpacity={0.3}
              name="Cadence"
              cursor={onSelectRun ? "pointer" : undefined}
              onClick={(d: { runId?: string }) => {
                if (d?.runId && onSelectRun) onSelectRun(d.runId);
              }}
              shape={(props: {
                cx?: number;
                cy?: number;
                payload?: { runId: string };
              }) => {
                const { cx, cy, payload } = props;
                if (cx === undefined || cy === undefined || !payload)
                  return <g />;
                const sel = payload.runId === selectedRunId;
                if (!sel) {
                  return (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={3.5}
                      fill="#10b981"
                      fillOpacity={0.3}
                    />
                  );
                }
                return (
                  <g>
                    <circle cx={cx} cy={cy} r={6.5} fill="black" />
                    <circle cx={cx} cy={cy} r={5.5} fill="white" />
                    <circle cx={cx} cy={cy} r={4.5} fill="#10b981" />
                  </g>
                );
              }}
            />
            <Line
              yAxisId="pace"
              type="monotone"
              dataKey="paceAvg"
              stroke="#1d4ed8"
              strokeWidth={2}
              dot={false}
              connectNulls
              name="Pace (rolling)"
            />
            <Line
              yAxisId="cad"
              type="monotone"
              dataKey="cadenceAvg"
              stroke="#047857"
              strokeWidth={2}
              dot={false}
              connectNulls
              name="Cadence (rolling)"
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
