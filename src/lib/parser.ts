import {
  HIST_LEN,
  HIST_MAX_BPM,
  HIST_MIN_BPM,
  type BiologicalSex,
  type ParseResult,
  type Run,
  type UserProfile,
  type VO2MaxSample,
} from "../types";

// Streaming, line-oriented parser for Apple Health export.xml.
//
// Two passes over the file:
//   Pass 1 — workouts, VO2Max records, RestingHeartRate records, and the
//            <Me> profile element. Per-workout WorkoutStatistics are
//            captured here.
//   Pass 2 — match HeartRate and RunningCadence records to the workout
//            windows discovered in pass 1, building per-bpm histograms of
//            seconds-at-each-HR so the dashboard can recompute zones on
//            the fly when the user changes thresholds.
//
// Two passes are necessary because Apple typically writes all top-level
// <Record> elements at the top of export.xml and the <Workout> blocks at the
// bottom — a single-pass parser would see HR samples before the workout
// they belong to and silently drop them.

export interface ProgressUpdate {
  fraction: number; // 0..1
  bytesProcessed: number;
  totalBytes: number;
  runsFound: number;
}

interface RawWorkout {
  id: string;
  startMs: number;
  endMs: number;
  durationSec: number;
  distanceKm: number;
  energyKcal: number | null;
  effortScore: number | null;
  avgHr: number | null;
  maxHr: number | null;
  avgSpeedMs: number | null;
  avgCadenceSpm: number | null;
  totalSteps: number | null;
  isIndoor: boolean | null;
}

interface WorkoutWindow {
  startMs: number;
  endMs: number;
  idx: number;
}

interface HrAccumulator {
  sumBpmDur: number; // weighted-by-duration sum of bpm
  totalDur: number; // seconds
  maxBpm: number;
  histogram: number[] | null; // lazily allocated when first sample lands
}

interface CadenceAccumulator {
  sum: number;
  count: number;
}

const ATTR_CACHE = new Map<string, RegExp>();
function attr(s: string, key: string): string | null {
  let re = ATTR_CACHE.get(key);
  if (!re) {
    re = new RegExp(`\\b${key}="([^"]*)"`);
    ATTR_CACHE.set(key, re);
  }
  const m = re.exec(s);
  return m ? m[1] : null;
}

function parseAppleDate(s: string | null): number | null {
  if (!s) return null;
  const iso = s.replace(" ", "T").replace(/ ([+-])(\d{2})(\d{2})$/, "$1$2:$3");
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

async function* readLines(
  file: File,
  onBytes: (n: number) => void,
): AsyncGenerator<string> {
  const reader = file
    .stream()
    .pipeThrough(new TextDecoderStream("utf-8"))
    .getReader();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      if (buf) yield buf;
      return;
    }
    onBytes(value.length);
    buf += value;
    let nl: number;
    while ((nl = buf.indexOf("\n")) !== -1) {
      yield buf.slice(0, nl);
      buf = buf.slice(nl + 1);
    }
  }
}

function parseSex(s: string | null): BiologicalSex | null {
  if (!s) return null;
  if (/Male/i.test(s) && !/Female/i.test(s)) return "male";
  if (/Female/i.test(s)) return "female";
  if (/Other/i.test(s)) return "other";
  return null;
}

function parseMeElement(line: string): Partial<UserProfile> {
  const dob = attr(line, "HKCharacteristicTypeIdentifierDateOfBirth");
  const sexRaw = attr(line, "HKCharacteristicTypeIdentifierBiologicalSex");
  return {
    dateOfBirth: dob && dob.length >= 8 ? dob : null,
    sex: parseSex(sexRaw),
  };
}

function parseWorkoutBlock(block: string): RawWorkout | null {
  if (!block.includes('workoutActivityType="HKWorkoutActivityTypeRunning"'))
    return null;

  const startMs = parseAppleDate(attr(block, "startDate"));
  const endMs = parseAppleDate(attr(block, "endDate"));
  if (startMs === null || endMs === null) return null;

  let distanceKm: number | null = null;
  const totalDistance = attr(block, "totalDistance");
  if (totalDistance) {
    const v = parseFloat(totalDistance);
    const unit = attr(block, "totalDistanceUnit");
    if (Number.isFinite(v)) {
      distanceKm = unit === "mi" ? v * 1.609344 : v;
    }
  }

  let durationSec: number | null = null;
  const durationStr = attr(block, "duration");
  if (durationStr) {
    const v = parseFloat(durationStr);
    const unit = attr(block, "durationUnit");
    if (Number.isFinite(v)) {
      durationSec = unit === "s" ? v : unit === "h" ? v * 3600 : v * 60;
    }
  }
  if (!durationSec) durationSec = (endMs - startMs) / 1000;

  let energyKcal: number | null = null;
  const energyStr = attr(block, "totalEnergyBurned");
  if (energyStr) {
    const v = parseFloat(energyStr);
    if (Number.isFinite(v)) energyKcal = v;
  }

  let effortScore: number | null = null;
  // True when the score came from Apple's auto-estimated stream instead of
  // a user-entered value. A subsequent non-estimated value will replace it.
  let effortIsEstimated = false;
  let avgHr: number | null = null;
  let maxHr: number | null = null;
  let avgSpeedMs: number | null = null;
  let avgCadenceSpm: number | null = null;
  let totalSteps: number | null = null;
  let isIndoor: boolean | null = null;

  const tryRecordEffort = (typeStr: string, valueStr: string | null) => {
    if (!valueStr) return;
    const v = parseFloat(valueStr);
    if (!Number.isFinite(v)) return;
    const isEst = /Estimated/i.test(typeStr);
    if (effortScore === null || (effortIsEstimated && !isEst)) {
      effortScore = v;
      effortIsEstimated = isEst;
    }
  };

  // Apple Watch (iOS 17+) structured workouts split a single run into
  // multiple <WorkoutActivity> segments, each carrying its own
  // <WorkoutStatistics>. The parent <Workout> has no aggregate stats in
  // that case — we have to sum the segments ourselves. Detect spans here
  // so we can route each WorkoutStatistics to the right accumulator.
  const activitySpans: Array<[number, number]> = [];
  {
    let i = 0;
    while (true) {
      const open = block.indexOf("<WorkoutActivity", i);
      if (open < 0) break;
      const close = block.indexOf("</WorkoutActivity>", open);
      if (close < 0) break;
      activitySpans.push([open, close + "</WorkoutActivity>".length]);
      i = close + 1;
    }
  }
  const hasActivities = activitySpans.length > 0;
  const isNested = (pos: number): boolean => {
    for (const [s, e] of activitySpans) {
      if (pos >= s && pos < e) return true;
    }
    return false;
  };

  // Aggregators for structured-workout sums / weighted averages.
  let distSumKm = 0;
  let stepSum = 0;
  let hrSumWeighted = 0;
  let hrSumWeight = 0;
  let hrMaxAgg = 0;
  let speedSumWeighted = 0;
  let speedSumWeight = 0;

  const childRe =
    /<(MetadataEntry|WorkoutStatistics|WorkoutEvent|Record)\b([^>]*?)\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = childRe.exec(block)) !== null) {
    const tag = m[1];
    const inner = m[0];
    const pos = m.index;
    if (tag === "MetadataEntry") {
      const key = attr(inner, "key");
      const value = attr(inner, "value");
      if (!key || !value) continue;
      // Match only true Effort Score keys (HKEffortScore /
      // HKWorkoutEffortScore), not unrelated effort-like fields such as
      // HKPhysicalEffortEstimationType (which describes how Apple's METs
      // stream was estimated, not the user's RPE).
      if (/EffortScore/i.test(key) || key === "HKEffortScore") {
        tryRecordEffort(key, value);
      } else if (key === "HKIndoorWorkout") {
        // Apple writes "1"/"0" or "true"/"false"; treat anything truthy
        // as indoor.
        isIndoor = value === "1" || value.toLowerCase() === "true";
      }
    } else if (tag === "WorkoutStatistics") {
      // Top-level stats are authoritative when present: Apple writes them
      // as the workout summary and they handle overlapping sub-activities
      // correctly. Nested stats inside <WorkoutActivity> are aggregated
      // as a fallback for structured workouts that don't include a
      // top-level summary (e.g. some iOS 17 interval exports). Some
      // workouts have *both* — and the nested ones can double-count when
      // Apple records parallel sub-activities for the same time window
      // (e.g. a "set" and its enclosing "rep"). The top-level value wins
      // in that case.
      const nested = isNested(pos);
      const type = attr(inner, "type") || "";
      const avgStr = attr(inner, "average");
      const maxStr = attr(inner, "maximum");
      const sumStr = attr(inner, "sum");
      const unit = attr(inner, "unit") || "";
      const startStr = attr(inner, "startDate");
      const endStr = attr(inner, "endDate");
      const avg = avgStr ? parseFloat(avgStr) : null;
      const max = maxStr ? parseFloat(maxStr) : null;
      const sum = sumStr ? parseFloat(sumStr) : null;
      const sMs = startStr ? parseAppleDate(startStr) : null;
      const eMs = endStr ? parseAppleDate(endStr) : null;
      const segDur = sMs !== null && eMs !== null && eMs > sMs
        ? (eMs - sMs) / 1000
        : 0;

      if (type === "HKQuantityTypeIdentifierHeartRate") {
        if (!nested) {
          if (avg !== null && Number.isFinite(avg)) avgHr = avg;
          if (max !== null && Number.isFinite(max)) maxHr = max;
        } else {
          if (avg !== null && Number.isFinite(avg) && segDur > 0) {
            hrSumWeighted += avg * segDur;
            hrSumWeight += segDur;
          }
          if (max !== null && Number.isFinite(max) && max > hrMaxAgg) {
            hrMaxAgg = max;
          }
        }
      } else if (type === "HKQuantityTypeIdentifierRunningSpeed") {
        if (avg !== null && Number.isFinite(avg)) {
          let mps = avg;
          if (unit === "km/hr" || unit === "km/h") mps = avg / 3.6;
          else if (unit === "mi/hr" || unit === "mph") mps = avg / 2.236936;
          if (!nested) {
            avgSpeedMs = mps;
          } else if (segDur > 0) {
            speedSumWeighted += mps * segDur;
            speedSumWeight += segDur;
          }
        }
      } else if (type === "HKQuantityTypeIdentifierStepCount") {
        if (sum !== null && Number.isFinite(sum)) {
          if (!nested) totalSteps = sum;
          else stepSum += sum;
        }
      } else if (
        type === "HKQuantityTypeIdentifierDistanceWalkingRunning"
      ) {
        if (sum !== null && Number.isFinite(sum)) {
          let km = sum;
          if (unit === "mi") km = sum * 1.609344;
          else if (unit === "m") km = sum / 1000;
          else if (unit === "yd") km = sum * 0.0009144;
          if (!nested) {
            distanceKm = km;
          } else {
            distSumKm += km;
          }
        }
      }
    } else if (tag === "Record") {
      // Apple Watch (watchOS 11+) writes Effort Scores as HKQuantityType
      // records. Match only types containing "EffortScore" — this avoids
      // HKQuantityTypeIdentifierPhysicalEffort (METs intensity) which is
      // a totally different metric despite the shared word.
      const recType = attr(inner, "type") || "";
      if (/EffortScore/i.test(recType)) {
        tryRecordEffort(recType, attr(inner, "value"));
      }
    }
  }

  // Apply structured-workout aggregates if we collected any.
  if (hasActivities) {
    if (distSumKm > 0 && (distanceKm === null || distanceKm === 0)) {
      distanceKm = distSumKm;
    }
    if (stepSum > 0 && totalSteps === null) totalSteps = stepSum;
    if (hrSumWeight > 0 && avgHr === null) avgHr = hrSumWeighted / hrSumWeight;
    if (hrMaxAgg > 0 && maxHr === null) maxHr = hrMaxAgg;
    if (speedSumWeight > 0 && avgSpeedMs === null) {
      avgSpeedMs = speedSumWeighted / speedSumWeight;
    }
  }

  // Catch-all: scan the workout block for any element whose attributes
  // mention "EffortScore" (in case Apple uses an element tag we don't
  // handle explicitly, like <WorkoutEffortScore value="6"/>). The narrow
  // match avoids HKPhysicalEffort and friends.
  if (effortScore === null) {
    const fallback = /<([A-Za-z][\w]*)\b([^>]*EffortScore[^>]*?)\/?>/gi;
    let fm: RegExpExecArray | null;
    while ((fm = fallback.exec(block)) !== null) {
      const tagInner = fm[0];
      const typeStr =
        attr(tagInner, "type") || attr(tagInner, "key") || fm[1];
      const valStr =
        attr(tagInner, "value") ||
        attr(tagInner, "average") ||
        attr(tagInner, "sum");
      tryRecordEffort(typeStr, valStr);
    }
  }

  // StepCount-derived cadence (preferred — exact and unambiguous).
  if (avgCadenceSpm === null && totalSteps !== null && durationSec > 0) {
    avgCadenceSpm = totalSteps / (durationSec / 60);
  }
  // Stride-length fallback. Apple's "Running Stride Length" is the distance
  // covered in a single step, so cadence is speed / stride (no 2× factor).
  if (avgCadenceSpm === null) {
    const strideStatsRe =
      /<WorkoutStatistics\b[^>]*type="HKQuantityTypeIdentifierRunningStrideLength"[^>]*>/;
    const sm = strideStatsRe.exec(block);
    if (sm) {
      const avgStride = attr(sm[0], "average");
      const stride = avgStride ? parseFloat(avgStride) : null;
      if (stride && stride > 0 && avgSpeedMs && avgSpeedMs > 0) {
        avgCadenceSpm = (avgSpeedMs * 60) / stride;
      }
    }
  }

  return {
    id: `${startMs}`,
    startMs,
    endMs,
    durationSec,
    distanceKm: distanceKm ?? 0,
    energyKcal,
    effortScore,
    avgHr,
    maxHr,
    avgSpeedMs,
    avgCadenceSpm,
    totalSteps,
    isIndoor,
  };
}

// Binary search for the workout whose window overlaps [sStart, sEnd].
// `windows` must be sorted by startMs. A forward-only hint was tempting for
// speed, but Apple Health records are sorted by *creationDate*, not start
// date, so samples for an earlier workout can appear after samples for a
// later one — a hint would silently drop those matches.
function findOverlappingWorkout(
  windows: WorkoutWindow[],
  sStart: number,
  sEnd: number,
): number {
  // First window with endMs >= sStart.
  let lo = 0;
  let hi = windows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (windows[mid].endMs < sStart) lo = mid + 1;
    else hi = mid;
  }
  if (lo >= windows.length) return -1;
  if (windows[lo].startMs > sEnd) return -1; // sample lies in a gap
  return lo;
}

interface Pass1Result {
  rawWorkouts: RawWorkout[];
  workoutWindows: WorkoutWindow[];
  vo2max: VO2MaxSample[];
  restingHrSamples: number[];
  profile: Partial<UserProfile>;
}

async function passOne(
  file: File,
  onProgress: (fraction: number, runsFound: number) => void,
): Promise<Pass1Result> {
  const rawWorkouts: RawWorkout[] = [];
  const workoutWindows: WorkoutWindow[] = [];
  const vo2max: VO2MaxSample[] = [];
  const restingHrSamples: number[] = [];
  // Diagnostic: every distinct type=/key= attribute value containing "Effort"
  // we see anywhere in the file. Logged at end of pass 1 so the user can
  // tell us exactly what their export uses if matching still fails.
  const effortStringsSeen = new Set<string>();
  let profile: Partial<UserProfile> = {};

  let bytes = 0;
  const total = file.size || 1;
  let lastProgress = performance.now();

  let inWorkout = false;
  let workoutBuf = "";

  const pushWorkout = (w: RawWorkout) => {
    rawWorkouts.push(w);
    workoutWindows.push({
      startMs: w.startMs,
      endMs: w.endMs,
      idx: rawWorkouts.length - 1,
    });
  };

  for await (const line of readLines(file, (n) => {
    bytes += n;
  })) {
    const now = performance.now();
    if (now - lastProgress > 100) {
      onProgress(bytes / total, rawWorkouts.length);
      lastProgress = now;
    }

    // Always-on diagnostic scan for effort strings, regardless of where
    // they appear in the file (top-level, inside a workout, metadata).
    if (line.indexOf("Effort") !== -1 || line.indexOf("effort") !== -1) {
      const mt = /\btype="([^"]*[Ee]ffort[^"]*)"/.exec(line);
      if (mt) effortStringsSeen.add(`type="${mt[1]}"`);
      const mk = /\bkey="([^"]*[Ee]ffort[^"]*)"/.exec(line);
      if (mk) effortStringsSeen.add(`key="${mk[1]}"`);
    }

    if (inWorkout) {
      workoutBuf += line + "\n";
      if (line.includes("</Workout>")) {
        const w = parseWorkoutBlock(workoutBuf);
        workoutBuf = "";
        inWorkout = false;
        if (w) pushWorkout(w);
      }
      continue;
    }

    if (line.includes("<Workout ") && !/<Workout\b[^>]*\/>/.test(line)) {
      if (line.includes("</Workout>")) {
        const w = parseWorkoutBlock(line);
        if (w) pushWorkout(w);
      } else {
        inWorkout = true;
        workoutBuf = line + "\n";
      }
      continue;
    }

    if (line.includes("<Me ")) {
      profile = { ...profile, ...parseMeElement(line) };
      continue;
    }

    if (line.includes("<Record ")) {
      const type = attr(line, "type");
      if (type === "HKQuantityTypeIdentifierVO2Max") {
        const valStr = attr(line, "value");
        const dStr = attr(line, "startDate") || attr(line, "creationDate");
        const ms = parseAppleDate(dStr);
        const v = valStr ? parseFloat(valStr) : NaN;
        if (Number.isFinite(v) && ms !== null) {
          vo2max.push({ date: new Date(ms).toISOString(), value: v });
        }
      } else if (type === "HKQuantityTypeIdentifierRestingHeartRate") {
        const valStr = attr(line, "value");
        const v = valStr ? parseFloat(valStr) : NaN;
        // Plausibility floor — Apple sometimes records sub-30 values when
        // the sensor was off-wrist for extended periods.
        if (Number.isFinite(v) && v >= 30 && v <= 120) {
          restingHrSamples.push(v);
        }
      }
    }
  }

  // Workouts must be sorted by startMs for pass 2's two-pointer scan.
  rawWorkouts.sort((a, b) => a.startMs - b.startMs);
  workoutWindows.length = 0;
  rawWorkouts.forEach((w, i) =>
    workoutWindows.push({ startMs: w.startMs, endMs: w.endMs, idx: i }),
  );

  if (effortStringsSeen.size > 0) {
    console.log(
      `[running-analytics] effort-related strings in export (${effortStringsSeen.size} distinct): ${[...effortStringsSeen].join(" · ")}`,
    );
  } else {
    console.log(
      `[running-analytics] no "Effort" strings found anywhere in the export — this Apple Health version may not include the Effort metric, or the user never logged one.`,
    );
  }

  return {
    rawWorkouts,
    workoutWindows,
    vo2max,
    restingHrSamples,
    profile,
  };
}

interface EffortAccumulator {
  score: number | null;
  estimated: boolean;
}

interface Pass2Result {
  hrAcc: HrAccumulator[];
  cadenceAcc: CadenceAccumulator[];
  effortAcc: EffortAccumulator[];
  observedMaxHr: number;
}

async function passTwo(
  file: File,
  workoutWindows: WorkoutWindow[],
  onProgress: (fraction: number) => void,
): Promise<Pass2Result> {
  const n = workoutWindows.length;
  const hrAcc: HrAccumulator[] = Array.from({ length: n }, () => ({
    sumBpmDur: 0,
    totalDur: 0,
    maxBpm: 0,
    histogram: null,
  }));
  const cadenceAcc: CadenceAccumulator[] = Array.from(
    { length: n },
    () => ({ sum: 0, count: 0 }),
  );
  const effortAcc: EffortAccumulator[] = Array.from({ length: n }, () => ({
    score: null,
    estimated: false,
  }));
  // Collect every distinct type/key string containing "Effort" we see in
  // the file so the user can diagnose what Apple actually exported.
  const seenEffortTypes = new Set<string>();
  let effortRecordsSeen = 0;
  let effortRecordsMatched = 0;
  let observedMaxHr = 0;

  // HR-match diagnostics (broken down by sample year + Apple's reason for
  // skipping). Helps us pinpoint why a chunk of samples never land.
  let hrSeen = 0;
  let hrMatched = 0;
  let hrUnparseable = 0;
  let hrBeforeAllWorkouts = 0;
  let hrAfterAllWorkouts = 0;
  let hrInGapBetweenWorkouts = 0;
  const hrMatchedByYear: Record<string, number> = {};
  const hrSeenByYear: Record<string, number> = {};
  let hrSampleMinMs = Number.POSITIVE_INFINITY;
  let hrSampleMaxMs = Number.NEGATIVE_INFINITY;

  let bytes = 0;
  const total = file.size || 1;
  let lastProgress = performance.now();
  let inWorkout = false;

  for await (const line of readLines(file, (n) => {
    bytes += n;
  })) {
    const now = performance.now();
    if (now - lastProgress > 100) {
      onProgress(bytes / total);
      lastProgress = now;
    }

    if (inWorkout) {
      if (line.includes("</Workout>")) inWorkout = false;
      continue;
    }
    if (line.includes("<Workout ") && !/<Workout\b[^>]*\/>/.test(line)) {
      if (!line.includes("</Workout>")) inWorkout = true;
      continue;
    }

    if (!line.includes("<Record ")) continue;
    const type = attr(line, "type");
    if (!type) continue;

    if (type === "HKQuantityTypeIdentifierHeartRate") {
      hrSeen++;
      const sMs = parseAppleDate(attr(line, "startDate"));
      const eMsRaw = parseAppleDate(attr(line, "endDate"));
      const eMs = eMsRaw ?? sMs;
      const valStr = attr(line, "value");
      const bpm = valStr ? parseFloat(valStr) : NaN;
      if (sMs === null || eMs === null || !Number.isFinite(bpm)) {
        hrUnparseable++;
        continue;
      }
      if (bpm > observedMaxHr) observedMaxHr = bpm;
      const year = new Date(sMs).getFullYear().toString();
      hrSeenByYear[year] = (hrSeenByYear[year] ?? 0) + 1;
      if (sMs < hrSampleMinMs) hrSampleMinMs = sMs;
      if (sMs > hrSampleMaxMs) hrSampleMaxMs = sMs;

      const wi = findOverlappingWorkout(workoutWindows, sMs, eMs);
      if (wi < 0) {
        // Classify why this sample didn't match — useful for diagnosing
        // mass-misses by date region.
        if (workoutWindows.length === 0) hrBeforeAllWorkouts++;
        else if (sMs < workoutWindows[0].startMs) hrBeforeAllWorkouts++;
        else if (sMs > workoutWindows[workoutWindows.length - 1].endMs)
          hrAfterAllWorkouts++;
        else hrInGapBetweenWorkouts++;
        continue;
      }
      hrMatched++;
      hrMatchedByYear[year] = (hrMatchedByYear[year] ?? 0) + 1;
      const w = workoutWindows[wi];
      const start = Math.max(sMs, w.startMs);
      const end = Math.min(eMs, w.endMs);
      let dur = (end - start) / 1000;
      if (dur < 0) dur = 0;
      // HR records often have start === end (instantaneous reading). Give
      // them a 1-second weight so they contribute to the histogram.
      if (dur === 0) dur = 1;

      const acc = hrAcc[w.idx];
      acc.sumBpmDur += bpm * dur;
      acc.totalDur += dur;
      if (bpm > acc.maxBpm) acc.maxBpm = bpm;

      // Bucket into the per-bpm histogram so chart-time threshold edits
      // can re-classify zones without re-parsing the export.
      const bucket = Math.round(bpm) - HIST_MIN_BPM;
      if (bucket >= 0 && bucket < HIST_LEN) {
        if (!acc.histogram) acc.histogram = new Array(HIST_LEN).fill(0);
        acc.histogram[bucket] += dur;
      }
      continue;
    }

    if (type === "HKQuantityTypeIdentifierRunningCadence") {
      const sMs = parseAppleDate(attr(line, "startDate"));
      const valStr = attr(line, "value");
      const v = valStr ? parseFloat(valStr) : NaN;
      if (sMs === null || !Number.isFinite(v)) continue;
      const wi = findOverlappingWorkout(workoutWindows, sMs, sMs);
      if (wi < 0) continue;
      const w = workoutWindows[wi];
      const acc = cadenceAcc[w.idx];
      acc.sum += v;
      acc.count++;
      continue;
    }

    if (/EffortScore/i.test(type)) {
      // Apple Watch Effort Scores appear as top-level Records (iOS 18+)
      // whose start/end dates overlap the workout window. We match only
      // types containing "EffortScore" to avoid HKPhysicalEffort (METs).
      seenEffortTypes.add(type);
      effortRecordsSeen++;
      const sMs = parseAppleDate(attr(line, "startDate"));
      const eMs = parseAppleDate(attr(line, "endDate")) ?? sMs;
      const valStr = attr(line, "value");
      const v = valStr ? parseFloat(valStr) : NaN;
      if (sMs === null || eMs === null || !Number.isFinite(v)) continue;
      const wi = findOverlappingWorkout(workoutWindows, sMs, eMs);
      if (wi < 0) continue;
      effortRecordsMatched++;
      const isEst = /Estimated/i.test(type);
      const acc = effortAcc[wi];
      if (acc.score === null || (acc.estimated && !isEst)) {
        acc.score = v;
        acc.estimated = isEst;
      }
    }
  }

  if (seenEffortTypes.size > 0 || effortRecordsSeen > 0) {
    console.log(
      `[running-analytics] effort records: ${effortRecordsSeen} seen, ${effortRecordsMatched} matched to workouts. Types: ${[...seenEffortTypes].join(", ")}`,
    );
  } else {
    console.log(
      `[running-analytics] no top-level effort records found in this export`,
    );
  }

  console.log(
    `[running-analytics] HR samples: ${hrSeen} seen, ${hrMatched} matched, ${hrUnparseable} unparseable, ${hrBeforeAllWorkouts} before any workout, ${hrAfterAllWorkouts} after any workout, ${hrInGapBetweenWorkouts} in gaps between workouts`,
  );
  const fmt = (ms: number) =>
    Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 19) : "—";
  console.log(
    `[running-analytics] HR sample window: ${fmt(hrSampleMinMs)} → ${fmt(hrSampleMaxMs)} · workout window: ${fmt(workoutWindows[0]?.startMs ?? NaN)} → ${fmt(workoutWindows[workoutWindows.length - 1]?.endMs ?? NaN)}`,
  );
  const years = new Set([
    ...Object.keys(hrSeenByYear),
    ...Object.keys(hrMatchedByYear),
  ]);
  for (const y of [...years].sort()) {
    const seen = hrSeenByYear[y] ?? 0;
    const matched = hrMatchedByYear[y] ?? 0;
    const pct = seen > 0 ? Math.round((100 * matched) / seen) : 0;
    console.log(
      `[running-analytics]   ${y}: ${matched}/${seen} HR samples matched (${pct}%)`,
    );
  }
  const withHist = hrAcc.filter((a) => a.histogram).length;
  console.log(
    `[running-analytics] workouts with HR histogram: ${withHist}/${hrAcc.length}`,
  );

  // HIST_MAX_BPM is referenced indirectly via HIST_LEN; keep the constant
  // imported so future bounds tweaks stay in sync.
  void HIST_MAX_BPM;

  return {
    hrAcc,
    cadenceAcc,
    effortAcc,
    observedMaxHr,
  };
}

export async function parseHealthXml(
  file: File,
  // Thresholds were previously passed in to classify zones during parsing.
  // Zones are now computed at chart-render time from each run's HR
  // histogram so threshold edits apply instantly — the parameter is kept
  // only for call-site compatibility.
  _thresholds: unknown,
  onProgress: (u: ProgressUpdate) => void,
): Promise<ParseResult> {
  const startedAt = performance.now();
  const totalBytes = file.size;
  const report = (fraction: number, runs: number) => {
    onProgress({
      fraction,
      bytesProcessed: Math.round(totalBytes * fraction),
      totalBytes,
      runsFound: runs,
    });
  };

  report(0, 0);

  const p1 = await passOne(file, (f, runs) => report(f * 0.45, runs));
  report(0.5, p1.rawWorkouts.length);

  const p2 = await passTwo(file, p1.workoutWindows, (f) =>
    report(0.5 + f * 0.45, p1.rawWorkouts.length),
  );

  // Build the final Run objects from pass-1 workouts + pass-2 aggregates.
  const runs: Run[] = p1.rawWorkouts.map((w, i) => {
    const hr = p2.hrAcc[i];
    let avgHr = w.avgHr;
    if (avgHr === null && hr.totalDur > 0) avgHr = hr.sumBpmDur / hr.totalDur;
    let maxHr = w.maxHr;
    if (maxHr === null && hr.maxBpm > 0) maxHr = hr.maxBpm;

    // Pace: prefer duration / distance over Apple's RunningSpeed.average.
    // Apple computes the latter as a sample-weighted mean of the
    // instantaneous speed stream, which drifts a few percent faster than
    // the duration/distance-derived pace (fast bursts get more samples
    // per second than slow segments). Duration/distance matches what the
    // Fitness app shows and what a runner intuitively expects.
    let avgPaceSecPerKm: number | null = null;
    if (w.distanceKm > 0 && w.durationSec > 0) {
      avgPaceSecPerKm = w.durationSec / w.distanceKm;
    } else if (w.avgSpeedMs && w.avgSpeedMs > 0) {
      avgPaceSecPerKm = 1000 / w.avgSpeedMs;
    }

    let avgCadenceSpm = w.avgCadenceSpm;
    if (avgCadenceSpm === null && p2.cadenceAcc[i].count > 0) {
      avgCadenceSpm = p2.cadenceAcc[i].sum / p2.cadenceAcc[i].count;
    }

    // HR records from Apple Health are instantaneous (startDate === endDate),
    // so each got nominal 1-second weight in pass 2. That means a 50-min
    // run with ~5-sec HR sampling produced a histogram totaling ~600s, not
    // 3000s — under-counting time-in-zone by ~5×. Scale the histogram so
    // its total matches the run's actual duration. This preserves the
    // *distribution* of HR across buckets (which is what we care about)
    // while making weekly minute totals comparable to single-zone runs.
    let hrHistogram = hr.histogram;
    if (hrHistogram && w.durationSec > 0) {
      let histSum = 0;
      for (const v of hrHistogram) histSum += v;
      if (histSum > 0 && Math.abs(histSum - w.durationSec) > 1) {
        const scale = w.durationSec / histSum;
        hrHistogram = hrHistogram.map((v) => v * scale);
      }
    }
    const zoneSource: Run["zoneSource"] = hrHistogram
      ? "samples"
      : avgHr !== null
        ? "avg-hr"
        : "none";

    // Effort score: nested-in-Workout values win, else fall back to the
    // top-level Record matched in pass 2.
    const effortScore = w.effortScore ?? p2.effortAcc[i].score;

    return {
      id: w.id,
      startDate: new Date(w.startMs).toISOString(),
      endDate: new Date(w.endMs).toISOString(),
      durationSec: w.durationSec,
      distanceKm: w.distanceKm,
      avgHr: avgHr !== null ? Math.round(avgHr) : null,
      maxHr: maxHr !== null ? Math.round(maxHr) : null,
      avgPaceSecPerKm,
      avgCadenceSpm,
      effortScore,
      energyKcal: w.energyKcal,
      hrHistogram,
      zoneSource,
      isIndoor: w.isIndoor,
    };
  });

  runs.sort((a, b) => a.startDate.localeCompare(b.startDate));
  p1.vo2max.sort((a, b) => a.date.localeCompare(b.date));

  const withEffort = runs.filter((r) => r.effortScore !== null).length;
  console.log(
    `[running-analytics] effort scores tagged: ${withEffort}/${runs.length} runs`,
  );

  // Observed max HR: prefer Apple's per-run maximum across all runs, fall
  // back to pass-2 sample max.
  let observedMaxHr = p2.observedMaxHr;
  for (const r of runs) {
    if (r.maxHr !== null && r.maxHr > observedMaxHr) observedMaxHr = r.maxHr;
  }

  // Resting HR: take the median of the parsed RestingHeartRate samples.
  let restingHr: number | null = null;
  if (p1.restingHrSamples.length > 0) {
    const sorted = [...p1.restingHrSamples].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    restingHr =
      sorted.length % 2 === 0
        ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
        : Math.round(sorted[mid]);
  }

  const profile: UserProfile = {
    dateOfBirth: p1.profile.dateOfBirth ?? null,
    sex: p1.profile.sex ?? null,
    observedMaxHr: observedMaxHr > 0 ? Math.round(observedMaxHr) : null,
    restingHr,
  };

  const excludedNoEffort = runs.filter((r) => r.effortScore === null).length;
  const parseDurationMs = performance.now() - startedAt;

  report(1, runs.length);

  return {
    runs,
    vo2max: p1.vo2max,
    // Always false now — we classify exclusively from raw HR samples using
    // the user's thresholds, regardless of whether Apple precomputed zones.
    hasZoneScores: false,
    excludedNoEffort,
    parseDurationMs,
    parsedAt: new Date().toISOString(),
    fileName: file.name,
    source: "apple-health",
    profile,
  };
}
