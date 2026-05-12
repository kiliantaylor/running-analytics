import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Run, ZoneThresholds } from "../../types";
import { ZONE_COLORS } from "../../types";
import { formatDateShort, timeInZoneForRun, weekKey } from "../../lib/metrics";

interface Props {
  runs: Run[];
  thresholds: ZoneThresholds;
  selectedWeek?: string | null;
  onSelectWeek?: (week: string) => void;
}

type Mode = "minutes" | "percent";
type ZoneNum = 1 | 2 | 3 | 4 | 5;
const ZONES: ZoneNum[] = [1, 2, 3, 4, 5];

interface WeekRow {
  week: string;
  z1: number;
  z2: number;
  z3: number;
  z4: number;
  z5: number;
  total: number;
}

export function TimeInZoneOverTime({
  runs,
  thresholds,
  selectedWeek,
  onSelectWeek,
}: Props) {
  const [mode, setMode] = useState<Mode>("minutes");

  const data = useMemo<WeekRow[]>(() => {
    const byWeek = new Map<string, Record<ZoneNum, number>>();
    for (const r of runs) {
      const tiz = timeInZoneForRun(r, thresholds);
      if (!tiz) continue;
      const wk = weekKey(r.startDate);
      const acc =
        byWeek.get(wk) ?? ({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<
          ZoneNum,
          number
        >);
      for (const z of ZONES) acc[z] += tiz[z] / 60;
      byWeek.set(wk, acc);
    }
    return Array.from(byWeek.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([wk, acc]) => {
        const total = ZONES.reduce((s, z) => s + acc[z], 0);
        return {
          week: wk,
          z1: acc[1],
          z2: acc[2],
          z3: acc[3],
          z4: acc[4],
          z5: acc[5],
          total,
        };
      });
  }, [runs, thresholds]);

  // For % mode, normalize each row to exactly 100 by computing the first
  // four zones as rounded percentages and assigning the remainder to Z5.
  // This guarantees the stack tops out at 100 (no FP overshoot) and keeps
  // the y-axis tick clean.
  const display = useMemo<WeekRow[]>(() => {
    if (mode === "minutes") return data;
    return data.map((row) => {
      if (row.total === 0) return row;
      const pct = (v: number) => Math.round((v / row.total) * 1000) / 10;
      const z1 = pct(row.z1);
      const z2 = pct(row.z2);
      const z3 = pct(row.z3);
      const z4 = pct(row.z4);
      const z5 = Math.max(0, 100 - z1 - z2 - z3 - z4);
      return { ...row, z1, z2, z3, z4, z5 };
    });
  }, [data, mode]);

  if (data.length === 0) {
    return (
      <div className="card">
        <div className="chart-title">Time-in-Zone Breakdown</div>
        <div className="chart-hint">
          No HR-zone data in the selected range. Open the zone settings panel
          to confirm your thresholds.
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <div className="chart-title">Time-in-Zone Breakdown</div>
          <div className="chart-hint">
            Each bar is a week. Z1 (grey) → Z5 (red), stacked bottom to top.
            Target a polarized mix: ~80% Z1–Z2, ~20% Z4–Z5, minimal Z3.
          </div>
        </div>
        <div className="flex text-xs rounded border border-neutral-300 dark:border-neutral-700 overflow-hidden shrink-0">
          <button
            onClick={() => setMode("minutes")}
            className={`px-2 py-1 ${
              mode === "minutes"
                ? "bg-neutral-200 dark:bg-neutral-700"
                : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
            }`}
          >
            Minutes
          </button>
          <button
            onClick={() => setMode("percent")}
            className={`px-2 py-1 ${
              mode === "percent"
                ? "bg-neutral-200 dark:bg-neutral-700"
                : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
            }`}
          >
            % of week
          </button>
        </div>
      </div>
      <div className="h-72 mt-3">
        <ResponsiveContainer>
          <BarChart
            data={display}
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
              tick={{ fontSize: 11 }}
              domain={mode === "percent" ? [0, 100] : ["auto", "auto"]}
              ticks={mode === "percent" ? [0, 25, 50, 75, 100] : undefined}
              tickFormatter={(v: number) =>
                mode === "percent"
                  ? `${Math.round(v)}%`
                  : `${Math.round(v)}`
              }
              allowDecimals={false}
              label={{
                value: mode === "percent" ? "% of week" : "minutes",
                angle: -90,
                position: "insideLeft",
                fontSize: 11,
              }}
              width={56}
            />
            <Tooltip
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0].payload as WeekRow;
                const total =
                  data.find((d) => d.week === row.week)?.total ?? row.total;
                return (
                  <div className="rounded bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 px-2 py-1.5 text-xs shadow space-y-0.5">
                    <div className="font-medium mb-1">
                      Week of {formatDateShort(String(label))}
                    </div>
                    {ZONES.map((z) => {
                      const val = row[`z${z}` as `z${ZoneNum}`];
                      if (!val) return null;
                      return (
                        <div
                          key={z}
                          className="flex items-center gap-2"
                          style={{ color: ZONE_COLORS[z] }}
                        >
                          <span
                            className="inline-block w-2 h-2 rounded-sm"
                            style={{ background: ZONE_COLORS[z] }}
                          />
                          <span className="text-neutral-900 dark:text-neutral-100">
                            Z{z}: {Math.round(val)}
                            {mode === "percent" ? "%" : " min"}
                          </span>
                        </div>
                      );
                    })}
                    <div className="text-neutral-500 mt-1 pt-1 border-t border-neutral-200 dark:border-neutral-800">
                      Total: {Math.round(total)} min
                    </div>
                  </div>
                );
              }}
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            {ZONES.map((z, zi) => (
              <Bar
                key={z}
                dataKey={`z${z}`}
                stackId="zone"
                fill={ZONE_COLORS[z]}
                name={`Z${z}`}
                isAnimationActive={false}
                cursor={onSelectWeek ? "pointer" : undefined}
                onClick={(d: { week?: string }) => {
                  if (d?.week && onSelectWeek) onSelectWeek(d.week);
                }}
                shape={(props: {
                  x?: number;
                  y?: number;
                  width?: number;
                  height?: number;
                  payload?: { week: string; total: number };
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
                  // Selected week: outline the whole stack with an inner
                  // white ring and an outer thin black ring. Each segment
                  // paints its share of the sides; the top and bottom
                  // segments add the corresponding cap so the outline
                  // wraps the full stack without painting between-segment
                  // dividers.
                  const isTop = zi === ZONES.length - 1;
                  const isBottom = zi === 0;
                  return (
                    <g>
                      <rect
                        x={x}
                        y={y}
                        width={width}
                        height={height}
                        fill={ZONE_COLORS[z]}
                      />
                      {sel && (
                        <>
                          {/* Black outer edges (drawn first so white covers gaps cleanly). */}
                          <line
                            x1={x - 1.5}
                            x2={x - 1.5}
                            y1={isBottom ? y + height + 1.5 : y + height}
                            y2={isTop ? y - 1.5 : y}
                            stroke="black"
                            strokeWidth={1}
                          />
                          <line
                            x1={x + width + 1.5}
                            x2={x + width + 1.5}
                            y1={isBottom ? y + height + 1.5 : y + height}
                            y2={isTop ? y - 1.5 : y}
                            stroke="black"
                            strokeWidth={1}
                          />
                          {isTop && (
                            <line
                              x1={x - 1.5}
                              x2={x + width + 1.5}
                              y1={y - 1.5}
                              y2={y - 1.5}
                              stroke="black"
                              strokeWidth={1}
                            />
                          )}
                          {isBottom && (
                            <line
                              x1={x - 1.5}
                              x2={x + width + 1.5}
                              y1={y + height + 1.5}
                              y2={y + height + 1.5}
                              stroke="black"
                              strokeWidth={1}
                            />
                          )}
                          {/* White inner ring on the segment edges. */}
                          <line
                            x1={x}
                            x2={x}
                            y1={y}
                            y2={y + height}
                            stroke="white"
                            strokeWidth={2}
                          />
                          <line
                            x1={x + width}
                            x2={x + width}
                            y1={y}
                            y2={y + height}
                            stroke="white"
                            strokeWidth={2}
                          />
                          {isTop && (
                            <line
                              x1={x}
                              x2={x + width}
                              y1={y}
                              y2={y}
                              stroke="white"
                              strokeWidth={2}
                            />
                          )}
                          {isBottom && (
                            <line
                              x1={x}
                              x2={x + width}
                              y1={y + height}
                              y2={y + height}
                              stroke="white"
                              strokeWidth={2}
                            />
                          )}
                        </>
                      )}
                    </g>
                  );
                }}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
