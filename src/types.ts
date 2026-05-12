// HR histogram bucket bounds. Dense array of length HIST_LEN, where index i
// represents bpm = HIST_MIN_BPM + i and the value is total seconds spent at
// that integer bpm during the run.
export const HIST_MIN_BPM = 50;
export const HIST_MAX_BPM = 220;
export const HIST_LEN = HIST_MAX_BPM - HIST_MIN_BPM + 1;

export interface Run {
  id: string;
  startDate: string; // ISO
  endDate: string; // ISO
  durationSec: number;
  distanceKm: number;
  avgHr: number | null;
  maxHr: number | null;
  avgPaceSecPerKm: number | null; // seconds per km
  avgCadenceSpm: number | null; // steps per minute
  effortScore: number | null; // RPE 1–10 (Apple Fitness Effort)
  energyKcal: number | null;
  // True for treadmill / indoor workouts where GPS distance/pace is
  // typically less reliable. null = unknown.
  isIndoor: boolean | null;
  // Per-bpm seconds histogram. Time-in-zone is computed from this at chart
  // render time using the user's current thresholds, so threshold edits
  // take effect immediately without re-parsing the export.
  hrHistogram: number[] | null;
  // How the histogram was built (or why we don't have one).
  //   "samples"  — per-second HR records (Apple Health beat-by-beat)
  //   "avg-hr"   — only an averaged HR is known (Strava CSV); the entire
  //                duration is classified to a single zone at render time
  //   "none"     — no HR signal available for this run
  zoneSource: "samples" | "avg-hr" | "none";
}

export interface VO2MaxSample {
  date: string; // ISO
  value: number; // mL/min·kg
}

export type DataSource = "apple-health" | "strava" | "combined";

export type BiologicalSex = "male" | "female" | "other";

export interface UserProfile {
  // ISO date string YYYY-MM-DD, when available from <Me> in Apple Health.
  dateOfBirth: string | null;
  sex: BiologicalSex | null;
  // Highest HR observed across all parsed runs — used as the basis for
  // default zone thresholds when the user hasn't set their own. Falls back
  // to a Tanaka age estimate if observation is too low.
  observedMaxHr: number | null;
  // Median resting HR from HKQuantityTypeIdentifierRestingHeartRate records
  // in Apple Health. Used as the base in Karvonen-method HRR zones.
  restingHr: number | null;
}

export interface ParseResult {
  runs: Run[];
  vo2max: VO2MaxSample[];
  hasZoneScores: boolean;
  excludedNoEffort: number;
  parseDurationMs: number;
  parsedAt: string; // ISO
  fileName: string;
  source: DataSource;
  profile: UserProfile;
}

export interface ZoneThresholds {
  // Lower bound (bpm, inclusive) for each zone.
  z1: number;
  z2: number;
  z3: number;
  z4: number;
  z5: number;
}

export const ZONE_COLORS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: "#9ca3af",
  2: "#3b82f6",
  3: "#10b981",
  4: "#f59e0b",
  5: "#ef4444",
};
