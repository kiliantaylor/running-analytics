import type { UserProfile, ZoneThresholds } from "../types";

// Standard 5-zone model based on max HR percentages used by Apple Fitness.
// Z1: <60%, Z2: 60–70%, Z3: 70–80%, Z4: 80–90%, Z5: 90–100%.
// We store the *lower* bound for each zone (inclusive).
export function defaultThresholdsFromMaxHr(maxHr: number): ZoneThresholds {
  return {
    z1: 0,
    z2: Math.round(maxHr * 0.6),
    z3: Math.round(maxHr * 0.7),
    z4: Math.round(maxHr * 0.8),
    z5: Math.round(maxHr * 0.9),
  };
}

export function maxHrFromAge(age: number): number {
  // Tanaka formula — closer to reality than 220-age.
  return Math.round(208 - 0.7 * age);
}

export function ageFromDob(dob: string | null, today = new Date()): number | null {
  if (!dob) return null;
  const [y, m, d] = dob.split("-").map(Number);
  if (!y || !m || !d) return null;
  const birth = new Date(y, m - 1, d);
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (
    monthDiff < 0 ||
    (monthDiff === 0 && today.getDate() < birth.getDate())
  ) {
    age--;
  }
  return age;
}

// Karvonen HRR thresholds. Each zone's lower bound is restingHr + pct * HRR
// where HRR = maxHr − restingHr. Standard 5-zone split: 60/70/80/90% HRR.
// This tends to give more nuanced zones than %max for runners with low
// resting HR, because it accounts for actual cardio reserve.
export function defaultThresholdsFromHRR(
  maxHr: number,
  restingHr: number,
): ZoneThresholds {
  const hrr = Math.max(40, maxHr - restingHr);
  return {
    z1: 0,
    z2: Math.round(restingHr + hrr * 0.6),
    z3: Math.round(restingHr + hrr * 0.7),
    z4: Math.round(restingHr + hrr * 0.8),
    z5: Math.round(restingHr + hrr * 0.9),
  };
}

// Pick the best default thresholds available given the user's profile.
// Preference order:
//   1. Karvonen HRR using observed max + resting (most personalized)
//   2. Karvonen HRR using age-based max + resting
//   3. %max with observed max
//   4. %max with age-based max (last resort, used age 35)
export function defaultThresholds(profile: UserProfile | null): ZoneThresholds {
  const age = ageFromDob(profile?.dateOfBirth ?? null);
  const ageMax = age !== null ? maxHrFromAge(age) : maxHrFromAge(35);
  const observed = profile?.observedMaxHr ?? null;
  const maxHr = observed !== null && observed >= 130 ? observed : ageMax;
  const resting = profile?.restingHr ?? null;
  if (resting !== null && resting >= 30 && resting <= 100) {
    return defaultThresholdsFromHRR(maxHr, resting);
  }
  return defaultThresholdsFromMaxHr(maxHr);
}

export const FALLBACK_THRESHOLDS: ZoneThresholds = defaultThresholdsFromMaxHr(
  maxHrFromAge(35),
);
