import { useMemo } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Run } from "../../types";
import { aggregateByWeek, formatDateShort } from "../../lib/metrics";
import { distanceInUnits, distanceLabel, type Units } from "../../lib/units";

interface Props {
  runs: Run[];
  units: Units;
  selectedWeek?: string | null;
  onSelectWeek?: (week: string) => void;
}

export function WeeklyMileageMonotony({
  runs,
  units,
  selectedWeek,
  onSelectWeek,
}: Props) {
  const data = useMemo(
    () =>
      aggregateByWeek(runs).map((w) => ({
        ...w,
        totalDist: distanceInUnits(w.totalKm, units),
      })),
    [runs, units],
  );
  const unit = distanceLabel(units);

  if (data.length === 0) {
    return (
      <div className="card">
        <div className="chart-title">Weekly Mileage & Training Monotony</div>
        <div className="chart-hint">No runs in selected range.</div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="chart-title">Weekly Mileage & Training Monotony</div>
      <div className="chart-hint">
        Bars show weekly {unit}. Line shows training monotony (mean daily load
        / std dev). Weeks above the 2.0 reference line are flagged in amber —
        sustained high monotony correlates with elevated injury risk.
      </div>
      <div className="h-72 mt-3">
        <ResponsiveContainer>
          <ComposedChart
            data={data}
            margin={{ top: 8, right: 24, bottom: 8, left: 8 }}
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
                style: { textAnchor: "middle" },
              }}
            />
            <YAxis
              yAxisId="mono"
              orientation="right"
              tick={{ fontSize: 11 }}
              domain={[0, "auto"]}
              label={{
                value: "monotony",
                angle: -90,
                position: "insideRight",
                fontSize: 11,
                style: { textAnchor: "middle" },
              }}
            />
            <Tooltip
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const dist = payload.find(
                  (p) => p.dataKey === "totalDist",
                )?.value;
                const mono = payload.find(
                  (p) => p.dataKey === "monotony",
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
                      Monotony:{" "}
                      {mono === null || mono === undefined
                        ? "n/a"
                        : Number(mono).toFixed(2)}
                    </div>
                  </div>
                );
              }}
            />
            <Bar
              yAxisId="km"
              dataKey="totalDist"
              name={`Weekly ${unit}`}
              // Explicit fill so the Legend swatch matches the typical
              // (non-amber, non-selected) bar color; the shape function
              // below paints each individual bar based on its monotony.
              fill="#3b82f6"
              cursor={onSelectWeek ? "pointer" : undefined}
              onClick={(d: { week?: string }) => {
                if (d?.week && onSelectWeek) onSelectWeek(d.week);
              }}
              shape={(props: {
                x?: number;
                y?: number;
                width?: number;
                height?: number;
                payload?: { week: string; monotony: number | null };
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
                const base =
                  payload.monotony !== null && payload.monotony > 2
                    ? "#f59e0b"
                    : "#3b82f6";
                const sel = payload.week === selectedWeek;
                return (
                  <g>
                    <rect
                      x={x}
                      y={y}
                      width={width}
                      height={height}
                      fill={base}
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
            <ReferenceLine
              yAxisId="mono"
              y={2}
              stroke="#f59e0b"
              strokeDasharray="4 3"
              label={{
                value: "2.0",
                position: "right",
                fontSize: 10,
                fill: "#f59e0b",
              }}
            />
            <Line
              yAxisId="mono"
              type="monotone"
              dataKey="monotony"
              stroke="#10b981"
              strokeWidth={2}
              dot={false}
              connectNulls={false}
              name="Monotony"
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
