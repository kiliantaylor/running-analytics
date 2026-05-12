import { useMemo } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { UserProfile, VO2MaxSample } from "../../types";
import { equispacedTicks, formatDateShort } from "../../lib/metrics";
import { ageFromDob } from "../../lib/zones";
import {
  getPercentileBands,
  percentileFitnessLabel,
  vo2ToPercentile,
} from "../../lib/vo2max";

interface Props {
  samples: VO2MaxSample[];
  profile: UserProfile;
}

const SPARSE_THRESHOLD = 8;

// Single emerald hue with sharply stepped opacity — higher percentile =
// noticeably darker green. The top band is deliberately saturated so the
// "elite" zone is unmistakable; the bottom is faint so low-percentile
// readings don't draw the eye.
const BAND_COLOR = "#10b981";
const BAND_OPACITIES = [0.02, 0.06, 0.13, 0.24, 0.36, 0.5];
// VO₂max values are drawn as a single indigo line — distinct hue from
// emerald so the data reads cleanly against any percentile band.
const LINE_COLOR = "#4f46e5";

export function VO2MaxChart({ samples, profile }: Props) {
  const data = useMemo(() => {
    if (samples.length === 0) return [];
    return samples.map((s) => ({
      t: new Date(s.date).getTime(),
      date: s.date,
      value: s.value,
    }));
  }, [samples]);

  const age = ageFromDob(profile.dateOfBirth);
  const percentileBands = useMemo(() => {
    if (age === null || !profile.sex || profile.sex === "other") return null;
    return getPercentileBands(age, profile.sex);
  }, [age, profile.sex]);

  const latest = samples.length > 0 ? samples[samples.length - 1] : null;
  const latestPercentile =
    latest && age !== null && profile.sex && profile.sex !== "other"
      ? vo2ToPercentile(latest.value, age, profile.sex)
      : null;

  if (data.length < SPARSE_THRESHOLD) {
    return (
      <div className="card">
        <div className="chart-title">VO₂max Trend</div>
        <div className="chart-hint">
          Only {data.length} VO₂max sample{data.length === 1 ? "" : "s"}{" "}
          available — not enough to draw a meaningful trend. Apple Watch needs
          longer outdoor runs at moderate intensity to estimate VO₂max.
        </div>
      </div>
    );
  }

  // Y-axis domain: include the percentile bands AND the user's data, so we
  // never crop either out.
  const yMinData = Math.min(...data.map((d) => d.value));
  const yMaxData = Math.max(...data.map((d) => d.value));
  const yMin = percentileBands
    ? Math.min(yMinData - 1, percentileBands.values[0].vo2 - 1)
    : yMinData - 2;
  const yMax = percentileBands
    ? Math.max(
        yMaxData + 1,
        percentileBands.values[percentileBands.values.length - 1].vo2 + 1,
      )
    : yMaxData + 2;

  // Y-axis ticks: equispaced, with the p50 value inserted so the
  // population median reads directly off the axis instead of needing a
  // separate label on the reference line.
  const p50Ticks = (() => {
    const base = equispacedTicks(yMin, yMax, 6, 5);
    if (!percentileBands) return base;
    const p50 = Math.round(percentileBands.values[3].vo2);
    if (!base.some((t) => Math.abs(t - p50) < 2)) {
      base.push(p50);
      base.sort((a, b) => a - b);
    }
    return base;
  })();

  return (
    <div className="card">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <div className="chart-title">VO₂max Trend</div>
          <div className="chart-hint">
            Apple Watch VO₂max estimates over time.{" "}
            {percentileBands ? (
              <>
                Background shading shows ACSM norms for {profile.sex}s aged{" "}
                {percentileBands.ageBand} — denser green = higher percentile.
                Dashed line is the population median.
              </>
            ) : (
              <>
                Add your date of birth and sex (or upload an Apple Health
                export — the <code>&lt;Me&gt;</code> block carries both) to
                see percentile context.
              </>
            )}
          </div>
        </div>
        {latestPercentile && latest && (
          <div className="shrink-0 text-right">
            <div className="text-2xl font-semibold leading-tight">
              {latest.value.toFixed(1)}
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400">
              latest · p{latestPercentile.label} ·{" "}
              <span className="font-medium text-neutral-700 dark:text-neutral-300">
                {percentileFitnessLabel(latestPercentile.percentile)}
              </span>
            </div>
          </div>
        )}
      </div>
      <div className="h-56 mt-3">
        <ResponsiveContainer>
          <ComposedChart
            data={data}
            margin={{ top: 8, right: 28, bottom: 28, left: 8 }}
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
              domain={[yMin, yMax]}
              tick={{ fontSize: 11 }}
              width={52}
              ticks={p50Ticks.length > 0 ? p50Ticks : undefined}
              tickFormatter={(v: number) => `${Math.round(v)}`}
              label={{
                value: "mL/min·kg",
                angle: -90,
                position: "insideLeft",
                fontSize: 11,
                style: { textAnchor: "middle" },
              }}
            />

            {/* Percentile bands behind the data — single emerald hue,
                opacity grows with percentile. */}
            {percentileBands &&
              [
                { lo: yMin, hi: percentileBands.values[0].vo2 },
                {
                  lo: percentileBands.values[0].vo2,
                  hi: percentileBands.values[2].vo2,
                },
                {
                  lo: percentileBands.values[2].vo2,
                  hi: percentileBands.values[3].vo2,
                },
                {
                  lo: percentileBands.values[3].vo2,
                  hi: percentileBands.values[4].vo2,
                },
                {
                  lo: percentileBands.values[4].vo2,
                  hi: percentileBands.values[5].vo2,
                },
                { lo: percentileBands.values[5].vo2, hi: yMax },
              ].map((b, i) => (
                <ReferenceArea
                  key={i}
                  y1={b.lo}
                  y2={b.hi}
                  fill={BAND_COLOR}
                  fillOpacity={BAND_OPACITIES[i]}
                  stroke="none"
                  ifOverflow="visible"
                />
              ))}

            {/* p50 reference line — median for age/sex. The numeric value
                lives on the y-axis tick (see p50Ticks above); the
                right-side label just names the line. */}
            {percentileBands && (
              <ReferenceLine
                y={percentileBands.values[3].vo2}
                stroke="currentColor"
                strokeOpacity={0.35}
                strokeDasharray="4 4"
                label={{
                  value: "p50",
                  position: "right",
                  fontSize: 10,
                  fill: "currentColor",
                  fillOpacity: 0.5,
                }}
              />
            )}

            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0].payload as (typeof data)[number];
                const pct =
                  age !== null && profile.sex && profile.sex !== "other"
                    ? vo2ToPercentile(p.value, age, profile.sex)
                    : null;
                return (
                  <div className="rounded bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 px-2 py-1 text-xs shadow">
                    <div className="font-medium">{formatDateShort(p.date)}</div>
                    <div>{p.value.toFixed(1)} mL/min·kg</div>
                    {pct && <div>~p{pct.label} for age/sex</div>}
                  </div>
                );
              }}
            />
            <Line
              type="monotone"
              dataKey="value"
              stroke={LINE_COLOR}
              strokeWidth={2.25}
              dot={false}
              connectNulls
              name="VO₂max"
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
