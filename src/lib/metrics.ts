import { HIST_MIN_BPM, type Run } from "../types";
import type { ZoneThresholds } from "../types";

// Minimum distance (km) for runs included in HR-based analytics like
// aerobic efficiency, pace/cadence trends, and running economy. Below
// ~2 mi HR hasn't reached steady state, so short workouts skew these
// metrics (HR runs lower than the working level, economy looks better
// than it is). 3.2 km ≈ 2 mi.
export const MIN_AEROBIC_DISTANCE_KM = 3.2;

// ---------- Zone classification ----------

export type ZoneNum = 1 | 2 | 3 | 4 | 5;
export type TimeInZoneSec = Record<ZoneNum, number>;

function classifyHr(bpm: number, t: ZoneThresholds): ZoneNum {
  if (bpm >= t.z5) return 5;
  if (bpm >= t.z4) return 4;
  if (bpm >= t.z3) return 3;
  if (bpm >= t.z2) return 2;
  return 1;
}

export function timeInZoneFromHistogram(
  hist: number[],
  t: ZoneThresholds,
): TimeInZoneSec {
  const out: TimeInZoneSec = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (let i = 0; i < hist.length; i++) {
    const sec = hist[i];
    if (!sec) continue;
    const bpm = i + HIST_MIN_BPM;
    out[classifyHr(bpm, t)] += sec;
  }
  return out;
}

export function timeInZoneForRun(
  run: Run,
  t: ZoneThresholds,
): TimeInZoneSec | null {
  if (run.hrHistogram) return timeInZoneFromHistogram(run.hrHistogram, t);
  if (run.avgHr !== null && run.durationSec > 0) {
    const out: TimeInZoneSec = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    out[classifyHr(run.avgHr, t)] = run.durationSec;
    return out;
  }
  return null;
}

// ---------- Date helpers ----------

const DAY_MS = 24 * 60 * 60 * 1000;

export function isoDay(d: Date | string): string {
  const x = typeof d === "string" ? new Date(d) : d;
  // Local-day string YYYY-MM-DD so charts align with the user's clock.
  const y = x.getFullYear();
  const m = String(x.getMonth() + 1).padStart(2, "0");
  const day = String(x.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// ISO week starting Monday — uses date of the Monday as the key.
export function weekKey(d: Date | string): string {
  const x = typeof d === "string" ? new Date(d) : new Date(d.getTime());
  const day = (x.getDay() + 6) % 7; // Mon=0 ... Sun=6
  x.setDate(x.getDate() - day);
  x.setHours(0, 0, 0, 0);
  return isoDay(x);
}

export function addDays(iso: string, n: number): string {
  // Parse YYYY-MM-DD as a *local* date — `new Date("2024-01-01")` is UTC
  // midnight, which in a negative-offset zone shifts to the previous local
  // day and causes addDays(7) to land on the wrong weekday. The Date(y,m,d)
  // constructor uses local time and handles month/year overflow correctly.
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d + n);
  return isoDay(date);
}

// Iterate week keys (Mondays) inclusively from the run set's earliest week
// to its latest week, even when no runs occurred in some weeks.
export function allWeeksBetween(runs: Run[]): string[] {
  if (runs.length === 0) return [];
  const first = weekKey(runs[0].startDate);
  const last = weekKey(runs[runs.length - 1].startDate);
  const out: string[] = [];
  let cur = first;
  while (cur <= last) {
    out.push(cur);
    cur = addDays(cur, 7);
  }
  return out;
}

// ---------- Filtering ----------

export function filterRunsByDateRange(
  runs: Run[],
  fromIso: string | null,
  toIso: string | null,
): Run[] {
  return runs.filter((r) => {
    const d = r.startDate.slice(0, 10);
    if (fromIso && d < fromIso) return false;
    if (toIso && d > toIso) return false;
    return true;
  });
}

// ---------- Weekly aggregates ----------

export interface WeekAgg {
  week: string;
  totalKm: number;
  runCount: number;
  longestKm: number;
  longestAvgHr: number | null;
  monotony: number | null; // mean(daily load) / sd(daily load)
}

export function aggregateByWeek(runs: Run[]): WeekAgg[] {
  if (runs.length === 0) return [];
  const byWeek = new Map<string, Run[]>();
  for (const r of runs) {
    const k = weekKey(r.startDate);
    const arr = byWeek.get(k) ?? [];
    arr.push(r);
    byWeek.set(k, arr);
  }
  const weeks = allWeeksBetween(runs);
  return weeks.map((w) => {
    const list = byWeek.get(w) ?? [];
    const totalKm = list.reduce((s, r) => s + r.distanceKm, 0);
    const longest = list.reduce<Run | null>(
      (best, r) => (best === null || r.distanceKm > best.distanceKm ? r : best),
      null,
    );

    // Daily load (Mon..Sun) for monotony — load = km*duration is one option,
    // but a simple km-based load is fine for recreational use.
    const dailyLoad = new Array(7).fill(0) as number[];
    for (const r of list) {
      const dayIdx =
        (new Date(r.startDate).getDay() + 6) % 7; // Mon=0
      dailyLoad[dayIdx] += r.distanceKm;
    }
    const mean = dailyLoad.reduce((a, b) => a + b, 0) / 7;
    const variance =
      dailyLoad.reduce((a, b) => a + (b - mean) ** 2, 0) / 7;
    const sd = Math.sqrt(variance);
    let monotony: number | null = null;
    if (sd > 1e-6) monotony = mean / sd;

    return {
      week: w,
      totalKm,
      runCount: list.length,
      longestKm: longest?.distanceKm ?? 0,
      longestAvgHr: longest?.avgHr ?? null,
      monotony,
    };
  });
}

// ---------- ACWR ----------

export interface ACWRPoint {
  date: string;
  acute: number; // 7-day rolling load
  chronic: number; // 28-day rolling load
  ratio: number | null;
}

export function computeACWR(runs: Run[]): ACWRPoint[] {
  if (runs.length === 0) return [];
  const start = new Date(runs[0].startDate);
  start.setHours(0, 0, 0, 0);
  const end = new Date(runs[runs.length - 1].startDate);
  end.setHours(0, 0, 0, 0);

  // Build daily km load.
  const daily = new Map<string, number>();
  for (const r of runs) {
    const k = isoDay(r.startDate);
    daily.set(k, (daily.get(k) ?? 0) + r.distanceKm);
  }

  const out: ACWRPoint[] = [];
  for (
    let t = start.getTime();
    t <= end.getTime();
    t += DAY_MS
  ) {
    const day = isoDay(new Date(t));
    let acute = 0;
    let chronic = 0;
    for (let i = 0; i < 28; i++) {
      const d = isoDay(new Date(t - i * DAY_MS));
      const load = daily.get(d) ?? 0;
      chronic += load;
      if (i < 7) acute += load;
    }
    acute /= 7;
    chronic /= 28;
    const ratio = chronic > 1e-6 ? acute / chronic : null;
    out.push({ date: day, acute, chronic, ratio });
  }
  return out;
}

// ---------- Linear regression (HR vs pace) ----------

export interface RegressionLine {
  slope: number;
  intercept: number;
  r2: number;
}

export function linearRegression(
  pts: Array<{ x: number; y: number }>,
): RegressionLine | null {
  if (pts.length < 2) return null;
  const n = pts.length;
  let sx = 0,
    sy = 0,
    sxx = 0,
    sxy = 0,
    syy = 0;
  for (const p of pts) {
    sx += p.x;
    sy += p.y;
    sxx += p.x * p.x;
    sxy += p.x * p.y;
    syy += p.y * p.y;
  }
  const denom = n * sxx - sx * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const slope = (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  const ssRes = syy - intercept * sy - slope * sxy;
  const ssTot = syy - (sy * sy) / n;
  const r2 = ssTot > 1e-9 ? 1 - ssRes / ssTot : 0;
  return { slope, intercept, r2 };
}

// ---------- Rolling average ----------

export function rollingAverage<T>(
  arr: T[],
  window: number,
  getValue: (t: T) => number | null,
): Array<number | null> {
  const out: Array<number | null> = [];
  const buf: number[] = [];
  for (const item of arr) {
    const v = getValue(item);
    if (v !== null && Number.isFinite(v)) buf.push(v);
    while (buf.length > window) buf.shift();
    if (buf.length === 0) out.push(null);
    else out.push(buf.reduce((a, b) => a + b, 0) / buf.length);
  }
  return out;
}

// Like rollingAverage, but each item contributes weighted by getWeight.
// Useful for trends across runs of unequal duration/distance, so a short
// fast workout doesn't pull the line as much as a long steady one.
export function rollingWeightedAverage<T>(
  arr: T[],
  window: number,
  getValue: (t: T) => number | null,
  getWeight: (t: T) => number | null,
): Array<number | null> {
  const out: Array<number | null> = [];
  const valBuf: number[] = [];
  const wtBuf: number[] = [];
  for (const item of arr) {
    const v = getValue(item);
    const w = getWeight(item);
    if (
      v !== null &&
      Number.isFinite(v) &&
      w !== null &&
      Number.isFinite(w) &&
      w > 0
    ) {
      valBuf.push(v);
      wtBuf.push(w);
    }
    while (valBuf.length > window) {
      valBuf.shift();
      wtBuf.shift();
    }
    if (valBuf.length === 0) {
      out.push(null);
      continue;
    }
    let num = 0;
    let den = 0;
    for (let i = 0; i < valBuf.length; i++) {
      num += valBuf[i] * wtBuf[i];
      den += wtBuf[i];
    }
    out.push(den > 0 ? num / den : null);
  }
  return out;
}

// ---------- Box plot stats ----------

export interface BoxStats {
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  count: number;
}

export function boxStats(values: number[]): BoxStats | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const q = (p: number): number => {
    const i = (sorted.length - 1) * p;
    const lo = Math.floor(i);
    const hi = Math.ceil(i);
    if (lo === hi) return sorted[lo];
    return sorted[lo] * (hi - i) + sorted[hi] * (i - lo);
  };
  return {
    min: sorted[0],
    q1: q(0.25),
    median: q(0.5),
    q3: q(0.75),
    max: sorted[sorted.length - 1],
    count: sorted.length,
  };
}

// ---------- Axis ticks ----------

// Generate equispaced tick values from a data range. The first and last
// ticks are guaranteed to be at "nice" rounded boundaries that fully
// contain the data, so the axis labels include the lower bound and upper
// bound rather than stopping a few units short.
//
//   min, max     — data extents (in whatever units the axis displays)
//   targetCount  — desired number of ticks (Recharts will use exactly the
//                  array returned; the actual count may differ by ±1)
//   snapTo       — step rounding (e.g. 5 for bpm, 15 for sec/km pace)
export function equispacedTicks(
  min: number,
  max: number,
  targetCount: number,
  snapTo: number,
): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return [];
  }
  const lo = Math.floor(min / snapTo) * snapTo;
  const hiCeil = Math.ceil(max / snapTo) * snapTo;
  const span = hiCeil - lo;
  if (span === 0) return [lo];
  const idealStep = span / Math.max(1, targetCount - 1);
  const step = Math.max(snapTo, Math.round(idealStep / snapTo) * snapTo);
  // Walk in `step` increments from lo until we cover hiCeil. Adjust hi so
  // the last tick lands on a multiple of step from lo — this is what
  // guarantees the spacing is exactly uniform.
  const intervals = Math.ceil((hiCeil - lo) / step);
  const ticks: number[] = [];
  for (let i = 0; i <= intervals; i++) ticks.push(lo + i * step);
  return ticks;
}

// ---------- Pace formatting ----------

// Re-export from units.ts so existing callers keep working without changes.
export { formatPace } from "./units";

export function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s}s`;
}

export function formatDateShort(iso: string): string {
  // Bare YYYY-MM-DD strings get parsed as UTC midnight by `new Date`, which
  // shifts to the previous local day in negative-offset zones — and that's
  // why Monday week-keys were rendering as the prior Sunday. Detect the
  // date-only form and use the local Date constructor instead.
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const d = ymd
    ? new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]))
    : new Date(iso);
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "2-digit",
  });
}
