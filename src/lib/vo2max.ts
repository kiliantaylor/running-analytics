import type { BiologicalSex } from "../types";

// ACSM normative VO₂max values (mL·kg⁻¹·min⁻¹) by sex, age group, and
// percentile. Source: ACSM's Guidelines for Exercise Testing and Prescription,
// 9th–10th editions (table is widely cited and reproduced).
//
// Each row is [p5, p10, p25, p50, p75, p90, p95] for the given age band.
type Row = [number, number, number, number, number, number, number];

const PCT_LABELS: number[] = [5, 10, 25, 50, 75, 90, 95];

interface AgeBand {
  min: number;
  max: number;
  male: Row;
  female: Row;
}

const TABLE: AgeBand[] = [
  {
    min: 20,
    max: 29,
    male: [29.0, 32.1, 40.1, 48.0, 55.2, 61.8, 66.3],
    female: [28.1, 30.6, 35.2, 41.4, 47.5, 53.2, 56.2],
  },
  {
    min: 30,
    max: 39,
    male: [27.2, 30.2, 35.9, 42.4, 49.2, 56.5, 59.8],
    female: [25.0, 27.5, 32.2, 38.4, 44.9, 50.1, 54.3],
  },
  {
    min: 40,
    max: 49,
    male: [24.2, 26.8, 31.9, 37.8, 45.0, 52.1, 55.6],
    female: [22.7, 24.5, 29.2, 34.5, 41.4, 46.9, 51.3],
  },
  {
    min: 50,
    max: 59,
    male: [20.9, 22.8, 27.1, 32.6, 39.7, 45.6, 50.7],
    female: [18.5, 20.9, 25.0, 30.7, 37.5, 42.9, 47.6],
  },
  {
    min: 60,
    max: 69,
    male: [17.4, 19.8, 23.7, 28.2, 34.5, 40.3, 43.0],
    female: [16.4, 17.8, 21.6, 26.5, 33.0, 38.6, 41.5],
  },
  {
    min: 70,
    max: 79,
    male: [16.3, 17.1, 20.4, 24.4, 30.4, 36.3, 39.7],
    female: [14.4, 16.2, 19.7, 24.4, 30.0, 35.0, 38.6],
  },
];

function bandFor(age: number): AgeBand | null {
  for (const b of TABLE) {
    if (age >= b.min && age <= b.max) return b;
  }
  // Outside table — pick nearest end.
  if (age < TABLE[0].min) return TABLE[0];
  return TABLE[TABLE.length - 1];
}

export interface PercentileBands {
  ageBand: string; // "30–39" etc.
  sex: BiologicalSex;
  values: Array<{ percentile: number; vo2: number }>;
}

export function getPercentileBands(
  age: number,
  sex: BiologicalSex,
): PercentileBands | null {
  if (sex === "other") return null;
  const band = bandFor(age);
  if (!band) return null;
  const row: Row = sex === "male" ? band.male : band.female;
  return {
    ageBand: `${band.min}–${band.max}`,
    sex,
    values: PCT_LABELS.map((p, i) => ({ percentile: p, vo2: row[i] })),
  };
}

// Linearly interpolate the user's percentile from the band, clamping to
// [<5, >95] at the ends.
export function vo2ToPercentile(
  vo2: number,
  age: number,
  sex: BiologicalSex,
): { label: string; percentile: number } | null {
  const bands = getPercentileBands(age, sex);
  if (!bands) return null;
  const vs = bands.values;
  if (vo2 < vs[0].vo2) return { label: "<5", percentile: 2.5 };
  if (vo2 >= vs[vs.length - 1].vo2) return { label: ">95", percentile: 97.5 };
  for (let i = 0; i < vs.length - 1; i++) {
    const lo = vs[i];
    const hi = vs[i + 1];
    if (vo2 >= lo.vo2 && vo2 < hi.vo2) {
      const t = (vo2 - lo.vo2) / (hi.vo2 - lo.vo2);
      const pct = lo.percentile + t * (hi.percentile - lo.percentile);
      return { label: Math.round(pct).toString(), percentile: pct };
    }
  }
  return null;
}

// One-line fitness label for the user's percentile range — mirrors ACSM's
// own categorical thresholds.
export function percentileFitnessLabel(percentile: number): string {
  if (percentile >= 90) return "Superior";
  if (percentile >= 70) return "Excellent";
  if (percentile >= 50) return "Good";
  if (percentile >= 30) return "Fair";
  if (percentile >= 10) return "Poor";
  return "Very poor";
}
