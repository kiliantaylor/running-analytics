import type { ParseResult, Run } from "../types";

// Match Strava and Apple Health runs by start-time proximity. The two
// platforms can disagree on the workout's start by a few seconds (Apple uses
// "started recording", Strava uses "first GPS fix"), so we accept up to
// 10 minutes of slack — generous, but the universe of starts in a day is
// small and avoids ever double-counting.
const MATCH_TOLERANCE_MS = 10 * 60 * 1000;

interface MergeStats {
  matched: number;
  stravaOnly: number;
  appleOnly: number;
  filledFromApple: number; // count of runs where Strava lacked a field that Apple supplied
}

// Field-level merge: prefer Strava, fall back to Apple Health when Strava
// is missing a value. Returns the merged Run plus a flag indicating whether
// any Apple field actually filled a gap (so the dashboard can surface it).
function mergeRun(strava: Run, apple: Run): { run: Run; usedApple: boolean } {
  let usedApple = false;
  const pick = <T>(s: T | null, a: T | null): T | null => {
    if (s !== null && s !== undefined) return s;
    if (a !== null && a !== undefined) {
      usedApple = true;
      return a;
    }
    return null;
  };

  // Apple's HR histogram gives a true per-bpm breakdown; Strava CSV gives
  // only an averaged HR. Always prefer Apple's histogram when present.
  const useAppleHist = !!apple.hrHistogram;
  if (useAppleHist) usedApple = true;

  const merged: Run = {
    id: strava.id,
    startDate: strava.startDate,
    endDate: strava.endDate,
    durationSec: strava.durationSec || apple.durationSec,
    distanceKm: strava.distanceKm || apple.distanceKm,
    avgHr: pick(strava.avgHr, apple.avgHr),
    maxHr: pick(strava.maxHr, apple.maxHr),
    avgPaceSecPerKm: pick(strava.avgPaceSecPerKm, apple.avgPaceSecPerKm),
    avgCadenceSpm: pick(strava.avgCadenceSpm, apple.avgCadenceSpm),
    effortScore: pick(strava.effortScore, apple.effortScore),
    energyKcal: pick(strava.energyKcal, apple.energyKcal),
    hrHistogram: useAppleHist ? apple.hrHistogram : strava.hrHistogram,
    zoneSource: useAppleHist
      ? apple.zoneSource
      : strava.zoneSource !== "none"
        ? strava.zoneSource
        : apple.zoneSource,
    // Either source flagging the run as indoor is authoritative — keep
    // null only when neither knows.
    isIndoor: strava.isIndoor ?? apple.isIndoor,
  };
  return { run: merged, usedApple };
}

export function mergeParseResults(
  strava: ParseResult | null,
  apple: ParseResult | null,
): ParseResult {
  if (!strava && !apple) {
    throw new Error("mergeParseResults called with no inputs");
  }
  if (!strava) return apple!;
  if (!apple) return strava;

  const stats: MergeStats = {
    matched: 0,
    stravaOnly: 0,
    appleOnly: 0,
    filledFromApple: 0,
  };

  // Greedy nearest-time match. Both lists are already sorted by start time.
  const usedApple = new Set<number>();
  const merged: Run[] = [];

  for (const sRun of strava.runs) {
    const sMs = new Date(sRun.startDate).getTime();
    let bestIdx = -1;
    let bestDiff = MATCH_TOLERANCE_MS;
    for (let i = 0; i < apple.runs.length; i++) {
      if (usedApple.has(i)) continue;
      const aMs = new Date(apple.runs[i].startDate).getTime();
      const diff = Math.abs(sMs - aMs);
      if (diff <= bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
      // Apple list is sorted; if we've moved past tolerance, no later
      // entry can be closer.
      if (aMs - sMs > MATCH_TOLERANCE_MS) break;
    }
    if (bestIdx >= 0) {
      const { run, usedApple: filled } = mergeRun(sRun, apple.runs[bestIdx]);
      merged.push(run);
      usedApple.add(bestIdx);
      stats.matched++;
      if (filled) stats.filledFromApple++;
    } else {
      merged.push(sRun);
      stats.stravaOnly++;
    }
  }
  for (let i = 0; i < apple.runs.length; i++) {
    if (!usedApple.has(i)) {
      merged.push(apple.runs[i]);
      stats.appleOnly++;
    }
  }
  merged.sort((a, b) => a.startDate.localeCompare(b.startDate));

  console.log(
    `[running-analytics] merged sources — ${stats.matched} matched, ${stats.stravaOnly} Strava-only, ${stats.appleOnly} Apple-only, ${stats.filledFromApple} runs had gaps filled from Apple Health`,
  );

  // VO2max only ever comes from Apple Health.
  return {
    runs: merged,
    vo2max: apple.vo2max,
    hasZoneScores: apple.hasZoneScores,
    excludedNoEffort: merged.filter((r) => r.effortScore === null).length,
    parseDurationMs: strava.parseDurationMs + apple.parseDurationMs,
    parsedAt: new Date().toISOString(),
    fileName: `${strava.fileName} + ${apple.fileName}`,
    source: "combined",
    profile: {
      // DOB/sex come from Apple Health's <Me> element. Strava's CSV doesn't
      // expose either, so Apple wins by default. Same for resting HR.
      dateOfBirth: apple.profile.dateOfBirth ?? strava.profile.dateOfBirth,
      sex: apple.profile.sex ?? strava.profile.sex,
      observedMaxHr: Math.max(
        apple.profile.observedMaxHr ?? 0,
        strava.profile.observedMaxHr ?? 0,
      ) || null,
      restingHr: apple.profile.restingHr ?? strava.profile.restingHr,
    },
  };
}
