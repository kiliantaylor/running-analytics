export type Units = "metric" | "imperial";

const KM_PER_MI = 1.609344;

export function distanceInUnits(km: number, units: Units): number {
  return units === "imperial" ? km / KM_PER_MI : km;
}

export function distanceLabel(units: Units): string {
  return units === "imperial" ? "mi" : "km";
}

export function paceLabel(units: Units): string {
  return units === "imperial" ? "/mi" : "/km";
}

// sec/km stored internally; convert to display unit (sec/mi for imperial).
export function paceInUnits(secPerKm: number, units: Units): number {
  return units === "imperial" ? secPerKm * KM_PER_MI : secPerKm;
}

export function formatPace(
  secPerKm: number | null,
  units: Units = "metric",
): string {
  if (secPerKm === null || !Number.isFinite(secPerKm)) return "—";
  // Round to whole seconds first so the seconds slot never overflows to 60
  // (e.g. 7:59.7 → 7:60). Doing the rounding on total seconds rather than
  // separately on minutes and seconds keeps the math clean.
  const totalSec = Math.round(paceInUnits(secPerKm, units));
  const m = Math.floor(totalSec / 60);
  const s = totalSec - m * 60;
  return `${m}:${String(s).padStart(2, "0")}${paceLabel(units)}`;
}
