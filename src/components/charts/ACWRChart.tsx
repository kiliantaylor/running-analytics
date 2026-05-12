import { useMemo } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Run } from "../../types";
import { computeACWR, formatDateShort } from "../../lib/metrics";
import { distanceInUnits, distanceLabel, type Units } from "../../lib/units";

interface Props {
  runs: Run[];
  units: Units;
}

export function ACWRChart({ runs, units }: Props) {
  const unit = distanceLabel(units);
  const data = useMemo(() => {
    const points = computeACWR(runs);
    // Skip first 28 days where chronic load is incomplete.
    return points
      .slice(28)
      .map((p) => ({ ...p, t: new Date(p.date).getTime() }));
  }, [runs]);

  if (data.length === 0) {
    return (
      <div className="card">
        <div className="chart-title">Acute:Chronic Workload Ratio (ACWR)</div>
        <div className="chart-hint">
          Need at least 28 days of running history to compute ACWR.
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="chart-title">Acute:Chronic Workload Ratio (ACWR)</div>
      <div className="chart-hint">
        7-day average load divided by 28-day average load. The 0.8–1.3 sweet
        spot keeps fitness building safely; ratios above 1.5 are associated
        with elevated injury risk.
      </div>
      <div className="h-64 mt-3">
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
              tick={{ fontSize: 11 }}
              domain={[0, 2]}
              ticks={[0, 0.5, 0.8, 1.3, 1.5, 2]}
            />
            <ReferenceArea
              y1={0.8}
              y2={1.3}
              fill="#10b981"
              fillOpacity={0.1}
            />
            <ReferenceArea
              y1={1.3}
              y2={1.5}
              fill="#f59e0b"
              fillOpacity={0.1}
            />
            <ReferenceArea y1={1.5} y2={2} fill="#ef4444" fillOpacity={0.12} />
            <ReferenceLine
              y={1.5}
              stroke="#ef4444"
              strokeDasharray="3 3"
              label={{
                value: "1.5",
                position: "right",
                fontSize: 10,
                fill: "#ef4444",
              }}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as (typeof data)[number];
                return (
                  <div className="rounded bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 px-2 py-1 text-xs shadow">
                    <div className="font-medium">{formatDateShort(p.date)}</div>
                    <div>
                      Ratio:{" "}
                      {p.ratio === null ? "—" : Number(p.ratio).toFixed(2)}
                    </div>
                    <div>
                      Acute: {distanceInUnits(p.acute, units).toFixed(1)}{" "}
                      {unit}/d
                    </div>
                    <div>
                      Chronic: {distanceInUnits(p.chronic, units).toFixed(1)}{" "}
                      {unit}/d
                    </div>
                  </div>
                );
              }}
            />
            <Area
              type="monotone"
              dataKey="ratio"
              stroke="#3b82f6"
              fill="#3b82f6"
              fillOpacity={0.15}
              connectNulls={false}
              name="ACWR"
            />
            <Line
              type="monotone"
              dataKey="ratio"
              stroke="#3b82f6"
              strokeWidth={2}
              dot={false}
              connectNulls={false}
              legendType="none"
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
