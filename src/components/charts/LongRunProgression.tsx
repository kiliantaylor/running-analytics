import { useMemo } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Run } from "../../types";
import {
  aggregateByWeek,
  equispacedTicks,
  formatDateShort,
} from "../../lib/metrics";
import { distanceInUnits, distanceLabel, type Units } from "../../lib/units";

interface Props {
  runs: Run[];
  units: Units;
  selectedWeek?: string | null;
  onSelectWeek?: (week: string) => void;
}

export function LongRunProgression({
  runs,
  units,
  selectedWeek,
  onSelectWeek,
}: Props) {
  const data = useMemo(
    () =>
      aggregateByWeek(runs).map((w) => ({
        ...w,
        longestDist: distanceInUnits(w.longestKm, units),
      })),
    [runs, units],
  );
  const unit = distanceLabel(units);

  const hrTicks = useMemo(() => {
    const hrs = data
      .map((d) => d.longestAvgHr)
      .filter((v): v is number => v !== null);
    if (hrs.length === 0) return [];
    return equispacedTicks(Math.min(...hrs), Math.max(...hrs), 6, 5);
  }, [data]);

  if (data.length === 0) {
    return (
      <div className="card">
        <div className="chart-title">Long Run Progression</div>
        <div className="chart-hint">No runs in selected range.</div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="chart-title">Long Run Progression</div>
      <div className="chart-hint">
        Distance of the longest run each week, with average HR overlaid.
        Steady distance growth at flat HR indicates aerobic base development.
      </div>
      <div className="h-56 mt-3">
        <ResponsiveContainer>
          <ComposedChart
            data={data}
            margin={{ top: 8, right: 16, bottom: 28, left: 8 }}
          >
            <CartesianGrid stroke="currentColor" strokeOpacity={0.08} />
            <XAxis
              dataKey="week"
              tick={{ fontSize: 10 }}
              tickFormatter={formatDateShort}
              minTickGap={24}
            />
            <YAxis
              yAxisId="km"
              tick={{ fontSize: 11 }}
              label={{
                value: unit,
                angle: -90,
                position: "insideLeft",
                fontSize: 11,
              }}
            />
            <YAxis
              yAxisId="hr"
              orientation="right"
              tick={{ fontSize: 11 }}
              domain={
                hrTicks.length > 0
                  ? [hrTicks[0], hrTicks[hrTicks.length - 1]]
                  : [100, 200]
              }
              ticks={hrTicks.length > 0 ? hrTicks : undefined}
              tickFormatter={(v: number) => `${Math.round(v)}`}
              allowDecimals={false}
              label={{
                value: "bpm",
                angle: 90,
                position: "insideRight",
                fontSize: 11,
              }}
            />
            <Tooltip
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const dist = payload.find(
                  (p) => p.dataKey === "longestDist",
                )?.value;
                const hr = payload.find(
                  (p) => p.dataKey === "longestAvgHr",
                )?.value;
                return (
                  <div className="rounded bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 px-2 py-1 text-xs shadow">
                    <div className="font-medium">
                      Week of {formatDateShort(String(label))}
                    </div>
                    <div>
                      {Number(dist ?? 0).toFixed(1)} {unit}
                    </div>
                    <div>
                      {hr === null || hr === undefined
                        ? "no HR"
                        : `${Math.round(Number(hr))} bpm avg`}
                    </div>
                  </div>
                );
              }}
            />
            <Bar
              yAxisId="km"
              dataKey="longestDist"
              fill="#3b82f6"
              name="Longest run"
              cursor={onSelectWeek ? "pointer" : undefined}
              onClick={(d: { week?: string }) => {
                if (d?.week && onSelectWeek) onSelectWeek(d.week);
              }}
              shape={(props: {
                x?: number;
                y?: number;
                width?: number;
                height?: number;
                payload?: { week: string };
              }) => {
                const { x, y, width, height, payload } = props;
                if (
                  x === undefined ||
                  y === undefined ||
                  width === undefined ||
                  height === undefined ||
                  !payload
                )
                  return <g />;
                const sel = payload.week === selectedWeek;
                return (
                  <g>
                    <rect
                      x={x}
                      y={y}
                      width={width}
                      height={height}
                      fill="#3b82f6"
                    />
                    {sel && (
                      <>
                        <rect
                          x={x - 1.5}
                          y={y - 1.5}
                          width={width + 3}
                          height={height + 3}
                          fill="none"
                          stroke="black"
                          strokeWidth={1}
                        />
                        <rect
                          x={x}
                          y={y}
                          width={width}
                          height={height}
                          fill="none"
                          stroke="white"
                          strokeWidth={2}
                        />
                      </>
                    )}
                  </g>
                );
              }}
            />
            <Line
              yAxisId="hr"
              type="monotone"
              dataKey="longestAvgHr"
              stroke="#ef4444"
              strokeWidth={2}
              dot={false}
              connectNulls
              name="Avg HR"
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
