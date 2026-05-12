import type { ParseResult, ZoneThresholds } from "../types";
import type { Units } from "./units";

// Bump :vN whenever the ParseResult shape or parser semantics change, so
// stale results from earlier versions get auto-discarded instead of showing
// wrong values. v14: Strava timestamps are now parsed as UTC (they are in
// activities.csv) instead of local time, so combined Apple+Strava uploads
// dedupe correctly outside the UTC zone.
const KEY_RESULT = "running-analytics:parse-result:v14";
const KEY_THRESHOLDS = "running-analytics:zone-thresholds:v1";
const KEY_UNITS = "running-analytics:units:v1";
const KEY_EXCLUDE_INDOOR = "running-analytics:exclude-indoor:v1";

export function saveParseResult(r: ParseResult): void {
  try {
    localStorage.setItem(KEY_RESULT, JSON.stringify(r));
  } catch (e) {
    // Quota is the only realistic failure here; keep silent so the UI still
    // renders this session even when persistence fails.
    console.warn("Could not persist parse result:", e);
  }
}

export function loadParseResult(): ParseResult | null {
  try {
    const raw = localStorage.getItem(KEY_RESULT);
    if (!raw) return null;
    return JSON.parse(raw) as ParseResult;
  } catch {
    return null;
  }
}

export function clearParseResult(): void {
  localStorage.removeItem(KEY_RESULT);
}

export function saveThresholds(t: ZoneThresholds): void {
  localStorage.setItem(KEY_THRESHOLDS, JSON.stringify(t));
}

export function loadThresholds(): ZoneThresholds | null {
  try {
    const raw = localStorage.getItem(KEY_THRESHOLDS);
    if (!raw) return null;
    return JSON.parse(raw) as ZoneThresholds;
  } catch {
    return null;
  }
}

export function saveUnits(u: Units): void {
  localStorage.setItem(KEY_UNITS, u);
}

export function loadUnits(): Units | null {
  const v = localStorage.getItem(KEY_UNITS);
  return v === "imperial" || v === "metric" ? v : null;
}

export function saveExcludeIndoor(v: boolean): void {
  localStorage.setItem(KEY_EXCLUDE_INDOOR, v ? "1" : "0");
}

export function loadExcludeIndoor(): boolean {
  return localStorage.getItem(KEY_EXCLUDE_INDOOR) === "1";
}
