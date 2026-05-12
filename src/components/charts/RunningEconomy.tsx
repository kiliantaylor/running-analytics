import { useMemo } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceArea,
  ReferenceLine,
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
  rollingAverage,
} from "../../lib/metrics";

interface Props {
  runs: Run[];
  selectedRunId?: string | null;
  onSelectRun?: (id: string) => void;
}

// Running economy index: meters per beat. Higher = more efficient.
// distance(m) / (avgHr * durationMin) gives meters per heartbeat.
function economyIndex(r: Run): number | null {
  if (
    r.avgHr === null ||
    r.avgHr <= 0 ||
    r.distanceKm < MIN_AEROBIC_DISTANCE_KM ||
    r.durationSec <= 0
  )
    return null;
  const distM = r.distanceKm * 1000;
  const beats = r.avgHr * (r.durationSec / 60);
  if (beats <= 0) return null;
  return distM / beats;
}

export function RunningEconomy({ runs, selectedRunId, onSelectRun }: Props) {
  const data = useMemo(() => {
    const eligible = runs
      .map((r) => ({ run: r, idx: economyIndex(r) }))
      .filter((d): d is { run: Run; idx: number } => d.idx !== null);
    const trend = rollingAverage(eligible, 8, (d) => d.idx);
    return eligible.map((d, i) => ({
      t: new Date(d.run.startDate).getTime(),
      date: d.run.startDate,
      runId: d.run.id,
      idx: d.idx,
      trend: trend[i],
    }));
  }, [runs]);

  const yTicks = (() => {
    if (data.length === 0) return [];
    const vs = data.map((d) => d.idx);
    return equispacedTicks(Math.min(...vs), Math.max(...vs), 6, 0.05);
  })();

  if (data.length < 3) {
    return (
      <div className="card">
        <div className="chart-title">Running Economy Index</div>
        <div className="chart-hint">
          Need at least 3 runs with HR and pace data.
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="chart-title">Running Economy Index</div>
      <div className="chart-hint">
        Meters per heartbeat (higher = more efficient). Typical ranges:{" "}
        <span style={{ color: "#ef4444" }}>&lt;1.0 untrained</span> ·{" "}
        <span style={{ color: "#f59e0b" }}>1.0–1.2 fit</span> ·{" "}
        <span style={{ color: "#10b981" }}>1.2–1.4 trained</span> ·{" "}
        <span style={{ color: "#0ea5e9" }}>≥1.4 elite</span>.
      </div>
      <div className="h-56 mt-3">
        <ResponsiveContainer>
          <ComposedChart
            data={data}
            margin={{ top: 8, right: 52, bottom: 28, left: 8 }}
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
              domain={
                yTicks.length > 0
                  ? [yTicks[0], yTicks[yTicks.length - 1]]
                  : [
                      (min: number) => Math.max(0, min * 0.95),
                      (max: number) => max * 1.05,
                    ]
              }
              ticks={yTicks.length > 0 ? yTicks : undefined}
              tickFormatter={(v: number) => v.toFixed(2)}
              width={56}
              label={{
                value: "m / heartbeat",
                angle: -90,
                position: "insideLeft",
                fontSize: 11,
                style: { textAnchor: "middle" },
              }}
            />
            <ReferenceArea
              y1={0}
              y2={1.0}
              fill="#ef4444"
              fillOpacity={0.06}
              ifOverflow="visible"
            />
            <ReferenceArea
              y1={1.0}
              y2={1.2}
              fill="#f59e0b"
              fillOpacity={0.06}
              ifOverflow="visible"
            />
            <ReferenceArea
              y1={1.2}
              y2={1.4}
              fill="#10b981"
              fillOpacity={0.06}
              ifOverflow="visible"
            />
            <ReferenceArea
              y1={1.4}
              y2={3}
              fill="#0ea5e9"
              fillOpacity={0.06}
              ifOverflow="visible"
            />
            <ReferenceLine
              y={1.2}
              stroke="#10b981"
              strokeDasharray="3 3"
              label={{
                value: "trained",
                position: "right",
                fontSize: 10,
                fill: "#10b981",
              }}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as (typeof data)[number];
                return (
                  <div className="rounded bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 px-2 py-1 text-xs shadow">
                    <div className="font-medium">{formatDateShort(p.date)}</div>
                    <div>{p.idx.toFixed(2)} m/beat</div>
                  </div>
                );
              }}
            />
            <Scatter
              dataKey="idx"
              name="Index"
              fill="#374151"
              fillOpacity={0.85}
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
                      fill="#374151"
                      fillOpacity={0.85}
                    />
                  );
                }
                return (
                  <g>
                    <circle cx={cx} cy={cy} r={6.5} fill="black" />
                    <circle cx={cx} cy={cy} r={5.5} fill="white" />
                    <circle cx={cx} cy={cy} r={4.5} fill="#374151" />
                  </g>
                );
              }}
            />
            <Line
              type="monotone"
              dataKey="trend"
              stroke="#3b82f6"
              strokeWidth={2}
              dot={false}
              connectNulls
              name="Trend"
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
