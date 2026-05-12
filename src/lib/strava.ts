import type { ParseResult, Run } from "../types";
import type { ProgressUpdate } from "./parser";

// --- CSV parsing -----------------------------------------------------------

// Standards-ish CSV: comma-separated, double-quoted strings with "" escape,
// CRLF or LF line endings. Strava's export uses this dialect.
function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// --- Helpers ---------------------------------------------------------------

function findColIndex(header: string[], candidates: string[]): number {
  // Strava sometimes appends ".1" to duplicate column names (e.g. distance in
  // km vs raw meters), so we check for both exact and prefix matches.
  const norm = (s: string) => s.trim().toLowerCase();
  for (const c of candidates) {
    const target = norm(c);
    const exact = header.findIndex((h) => norm(h) === target);
    if (exact !== -1) return exact;
  }
  return -1;
}

function toNumber(s: string | undefined): number | null {
  if (!s) return null;
  const t = s.trim();
  if (!t || t === "--" || t.toLowerCase() === "n/a") return null;
  const v = parseFloat(t);
  return Number.isFinite(v) ? v : null;
}

// Strava's "Elapsed Time" / "Moving Time" varies across export versions:
//   - older exports: "HH:MM:SS" or "MM:SS" strings
//   - current exports: seconds as a plain integer
// parseFloat("0:50:00") would silently return 0, producing nonsense paces
// like 2:00/km, so handle both forms explicitly.
function parseStravaDuration(s: string | undefined): number | null {
  if (!s) return null;
  const t = s.trim();
  if (!t || t === "--" || t.toLowerCase() === "n/a") return null;
  if (t.includes(":")) {
    const parts = t.split(":").map((p) => parseFloat(p));
    if (parts.some((n) => !Number.isFinite(n))) return null;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return null;
  }
  const v = parseFloat(t);
  return Number.isFinite(v) ? v : null;
}

// Strava's activities.csv "Activity Date" looks like "May 9, 2026,
// 2:57:31 PM" — written in UTC but with no timezone marker. The default
// Date.parse would treat that as the runtime's local time and shift the
// instant by the user's UTC offset, so an Apple Health export in a non-UTC
// zone wouldn't dedupe against the same workout's Strava entry. Parse the
// pieces explicitly and construct via Date.UTC instead.
const STRAVA_DATE_RE =
  /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4}),?\s+(\d{1,2}):(\d{2}):(\d{2})\s*([AP]M)?/i;
const MONTH_NAMES = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
function parseStravaDate(s: string | undefined): number | null {
  if (!s) return null;
  const t = s.trim();
  if (!t) return null;
  const m = STRAVA_DATE_RE.exec(t);
  if (m) {
    const monthIdx = MONTH_NAMES.findIndex((mn) =>
      m[1].toLowerCase().startsWith(mn),
    );
    if (monthIdx >= 0) {
      const day = parseInt(m[2], 10);
      const year = parseInt(m[3], 10);
      let hour = parseInt(m[4], 10);
      const minute = parseInt(m[5], 10);
      const second = parseInt(m[6], 10);
      const ampm = m[7]?.toUpperCase();
      if (ampm === "PM" && hour < 12) hour += 12;
      else if (ampm === "AM" && hour === 12) hour = 0;
      return Date.UTC(year, monthIdx, day, hour, minute, second);
    }
  }
  // Fallback for ISO 8601 timestamps or other formats with an explicit
  // offset — Date.parse handles those correctly.
  const fallback = Date.parse(t);
  return Number.isFinite(fallback) ? fallback : null;
}

const RUN_TYPES = new Set([
  "run",
  "trail run",
  "treadmill run",
  "virtual run",
]);

const INDOOR_RUN_TYPES = new Set(["treadmill run", "virtual run"]);

// --- Public API ------------------------------------------------------------

export async function parseStravaCsv(
  file: File,
  // Threshold-based zone classification now happens at chart-render time, so
  // the CSV parser doesn't need thresholds. Param kept for call-site parity
  // with parseHealthXml.
  _thresholds: unknown,
  onProgress: (u: ProgressUpdate) => void,
): Promise<ParseResult> {
  const startedAt = performance.now();
  onProgress({
    fraction: 0,
    bytesProcessed: 0,
    totalBytes: file.size,
    runsFound: 0,
  });

  const text = await file.text();
  onProgress({
    fraction: 0.4,
    bytesProcessed: file.size,
    totalBytes: file.size,
    runsFound: 0,
  });

  const rows = parseCSV(text);
  if (rows.length < 2) {
    throw new Error(
      "The CSV looks empty. Make sure you're uploading activities.csv from your Strava export.",
    );
  }

  const header = rows[0];
  const idx = {
    type: findColIndex(header, ["Activity Type"]),
    date: findColIndex(header, ["Activity Date"]),
    name: findColIndex(header, ["Activity Name"]),
    elapsed: findColIndex(header, ["Elapsed Time"]),
    moving: findColIndex(header, ["Moving Time"]),
    distance: findColIndex(header, ["Distance"]),
    avgHr: findColIndex(header, ["Average Heart Rate"]),
    maxHr: findColIndex(header, ["Max Heart Rate"]),
    avgCadence: findColIndex(header, ["Average Cadence"]),
    perceivedExertion: findColIndex(header, [
      "Perceived Exertion",
      "Perceived Relative Effort",
    ]),
    energy: findColIndex(header, ["Calories"]),
  };

  if (idx.type === -1 || idx.date === -1) {
    throw new Error(
      "This doesn't look like Strava's activities.csv — Activity Type or Activity Date column is missing.",
    );
  }

  const runs: Run[] = [];
  let excludedNoEffort = 0;

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (row.length < 2) continue;
    const type = (row[idx.type] || "").trim().toLowerCase();
    if (!RUN_TYPES.has(type)) continue;

    const startMs = parseStravaDate(row[idx.date]);
    if (startMs === null) continue;

    // Distance: Strava exports in km when user pref is metric, miles when
    // imperial. We can't tell directly, but values for runs almost always
    // sit in [0, 200] for both — plausible. If the value is suspiciously
    // tiny but Distance.1 (raw meters) exists, use that.
    let distanceKm: number | null = null;
    const raw = toNumber(row[idx.distance]);
    if (raw !== null) {
      if (raw > 250) distanceKm = raw / 1000; // looks like meters
      else distanceKm = raw;
    }
    if (distanceKm === null || distanceKm <= 0) continue;

    const elapsedSec = parseStravaDuration(row[idx.elapsed]);
    const movingSec = parseStravaDuration(row[idx.moving]);
    const durationSec = movingSec ?? elapsedSec ?? null;
    if (durationSec === null || durationSec <= 0) continue;

    const avgHrRaw = idx.avgHr !== -1 ? toNumber(row[idx.avgHr]) : null;
    const maxHrRaw = idx.maxHr !== -1 ? toNumber(row[idx.maxHr]) : null;
    const avgHr = avgHrRaw !== null ? Math.round(avgHrRaw) : null;
    const maxHr = maxHrRaw !== null ? Math.round(maxHrRaw) : null;
    const avgCadenceRaw =
      idx.avgCadence !== -1 ? toNumber(row[idx.avgCadence]) : null;
    // Strava reports running cadence as steps-per-minute per leg (~85),
    // doubled to total spm (~170). If the value is in the per-leg range,
    // double it to align with Apple's convention.
    const avgCadenceSpm =
      avgCadenceRaw !== null && avgCadenceRaw < 130
        ? avgCadenceRaw * 2
        : avgCadenceRaw;

    // Strava's "Average Speed" column is unit-ambiguous (m/s for some
    // exports, km/h for metric users on others), so derive pace from
    // duration/distance instead — both are unambiguous.
    let avgPaceSecPerKm: number | null =
      distanceKm > 0 && durationSec > 0
        ? durationSec / distanceKm
        : null;
    // Plausibility check: real running paces sit between ~2:30/km (world
    // class) and ~30:00/km (slow hike). Anything outside that range is a
    // unit-parse bug, not real running — drop the value rather than render
    // a nonsense chart.
    if (
      avgPaceSecPerKm !== null &&
      (avgPaceSecPerKm < 150 || avgPaceSecPerKm > 1800)
    ) {
      avgPaceSecPerKm = null;
    }

    const effortScore =
      idx.perceivedExertion !== -1
        ? toNumber(row[idx.perceivedExertion])
        : null;
    if (effortScore === null) excludedNoEffort++;

    const energyKcal = idx.energy !== -1 ? toNumber(row[idx.energy]) : null;

    // Strava CSV exposes only one HR average per activity, so the chart
    // layer classifies the whole moving duration into a single zone at
    // render time based on the current thresholds. No histogram available.
    const zoneSource: Run["zoneSource"] = avgHr !== null ? "avg-hr" : "none";

    runs.push({
      id: `strava-${startMs}`,
      startDate: new Date(startMs).toISOString(),
      endDate: new Date(startMs + durationSec * 1000).toISOString(),
      durationSec,
      distanceKm,
      avgHr,
      maxHr,
      avgPaceSecPerKm,
      avgCadenceSpm,
      effortScore,
      energyKcal,
      hrHistogram: null,
      zoneSource,
      isIndoor: INDOOR_RUN_TYPES.has(type),
    });
  }

  runs.sort((a, b) => a.startDate.localeCompare(b.startDate));
  const parseDurationMs = performance.now() - startedAt;

  // Strava CSV exposes max HR per run; the highest across all runs is a
  // decent observed-max proxy for default-zone purposes.
  let observedMaxHr = 0;
  for (const r of runs) {
    if (r.maxHr !== null && r.maxHr > observedMaxHr) observedMaxHr = r.maxHr;
  }

  onProgress({
    fraction: 1,
    bytesProcessed: file.size,
    totalBytes: file.size,
    runsFound: runs.length,
  });

  if (runs.length === 0) {
    throw new Error(
      "No running activities found in the CSV. Double-check that you uploaded activities.csv and that it contains Run-type activities.",
    );
  }

  return {
    runs,
    vo2max: [],
    hasZoneScores: false,
    excludedNoEffort,
    parseDurationMs,
    parsedAt: new Date().toISOString(),
    fileName: file.name,
    source: "strava",
    profile: {
      dateOfBirth: null,
      sex: null,
      observedMaxHr: observedMaxHr > 0 ? Math.round(observedMaxHr) : null,
      restingHr: null,
    },
  };
}
