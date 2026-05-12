import { useState } from "react";
import type { UserProfile, ZoneThresholds } from "../types";
import {
  ageFromDob,
  defaultThresholdsFromHRR,
  defaultThresholdsFromMaxHr,
  maxHrFromAge,
} from "../lib/zones";

interface Props {
  thresholds: ZoneThresholds;
  zoneSourceSummary: { samples: number; "avg-hr": number; none: number };
  profile: UserProfile;
  onSave: (t: ZoneThresholds) => void;
}

export function ZoneSettings({
  thresholds,
  zoneSourceSummary,
  profile,
  onSave,
}: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ZoneThresholds>(thresholds);
  const [maxHrInput, setMaxHrInput] = useState<number | "">(
    profile.observedMaxHr ?? "",
  );
  const [restingHrInput, setRestingHrInput] = useState<number | "">(
    profile.restingHr ?? "",
  );
  const [ageInput, setAgeInput] = useState<number | "">(
    ageFromDob(profile.dateOfBirth) ?? "",
  );

  const update = (k: keyof ZoneThresholds, v: number) => {
    setDraft({ ...draft, [k]: v });
  };

  const total =
    zoneSourceSummary.samples +
    zoneSourceSummary["avg-hr"] +
    zoneSourceSummary.none;

  const applyKarvonen = () => {
    const max =
      typeof maxHrInput === "number"
        ? maxHrInput
        : typeof ageInput === "number"
          ? maxHrFromAge(ageInput)
          : null;
    const rest = typeof restingHrInput === "number" ? restingHrInput : null;
    if (max !== null && rest !== null) {
      setDraft(defaultThresholdsFromHRR(max, rest));
    } else if (max !== null) {
      setDraft(defaultThresholdsFromMaxHr(max));
    }
  };

  const applyPctMax = () => {
    const max =
      typeof maxHrInput === "number"
        ? maxHrInput
        : typeof ageInput === "number"
          ? maxHrFromAge(ageInput)
          : null;
    if (max !== null) setDraft(defaultThresholdsFromMaxHr(max));
  };

  return (
    <div>
      <button
        onClick={() => setOpen((o) => !o)}
        className="text-sm text-neutral-600 dark:text-neutral-400 hover:underline"
      >
        Zone settings
      </button>
      {open && (
        <div className="mt-3 card text-sm">
          <div className="mb-3 text-xs text-neutral-500 dark:text-neutral-400 space-y-0.5">
            {zoneSourceSummary.samples > 0 && (
              <div>
                ✓ {zoneSourceSummary.samples} of {total} runs classified from
                per-second HR samples — your edits below take effect on these
                instantly.
              </div>
            )}
            {zoneSourceSummary["avg-hr"] > 0 && (
              <div>
                {zoneSourceSummary["avg-hr"]} runs (Strava-only) use the
                run&rsquo;s average HR as a single-zone classification.
              </div>
            )}
            {zoneSourceSummary.none > 0 && (
              <div>
                {zoneSourceSummary.none} runs have no HR data — zone chart
                excludes them.
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
            <label className="flex flex-col">
              <span className="text-xs text-neutral-500">Max HR (bpm)</span>
              <input
                type="number"
                min={120}
                max={230}
                value={maxHrInput}
                onChange={(e) =>
                  setMaxHrInput(
                    e.target.value === "" ? "" : Number(e.target.value),
                  )
                }
                placeholder={
                  profile.observedMaxHr
                    ? `${profile.observedMaxHr} (observed)`
                    : "e.g. 190"
                }
                className="rounded border border-neutral-300 dark:border-neutral-700 bg-transparent px-2 py-1"
              />
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-neutral-500">Resting HR (bpm)</span>
              <input
                type="number"
                min={30}
                max={100}
                value={restingHrInput}
                onChange={(e) =>
                  setRestingHrInput(
                    e.target.value === "" ? "" : Number(e.target.value),
                  )
                }
                placeholder={
                  profile.restingHr
                    ? `${profile.restingHr} (median from Apple Health)`
                    : "e.g. 55"
                }
                className="rounded border border-neutral-300 dark:border-neutral-700 bg-transparent px-2 py-1"
              />
            </label>
            <label className="flex flex-col">
              <span className="text-xs text-neutral-500">Age (optional)</span>
              <input
                type="number"
                min={10}
                max={100}
                value={ageInput}
                onChange={(e) =>
                  setAgeInput(
                    e.target.value === "" ? "" : Number(e.target.value),
                  )
                }
                placeholder={
                  ageFromDob(profile.dateOfBirth) !== null
                    ? `${ageFromDob(profile.dateOfBirth)} (from DOB)`
                    : "Used only if max HR is blank"
                }
                className="rounded border border-neutral-300 dark:border-neutral-700 bg-transparent px-2 py-1"
              />
            </label>
          </div>

          <div className="mb-3 flex flex-wrap gap-2">
            <button
              onClick={applyKarvonen}
              className="text-xs px-3 py-1 rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800"
            >
              Apply Karvonen (HRR-based)
            </button>
            <button
              onClick={applyPctMax}
              className="text-xs px-3 py-1 rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800"
            >
              Apply %-of-max
            </button>
          </div>

          <div className="grid grid-cols-5 gap-2 mb-3">
            {(["z1", "z2", "z3", "z4", "z5"] as const).map((k, i) => (
              <label key={k} className="flex flex-col">
                <span className="text-xs text-neutral-500">
                  Z{i + 1} ≥ (bpm)
                </span>
                <input
                  type="number"
                  value={draft[k]}
                  onChange={(e) => update(k, Number(e.target.value))}
                  className="rounded border border-neutral-300 dark:border-neutral-700 bg-transparent px-2 py-1"
                />
              </label>
            ))}
          </div>

          <div className="text-xs text-neutral-500 dark:text-neutral-400 mb-3">
            Karvonen splits HRR (= max − resting) into 60/70/80/90% bands and
            adds resting back to each. Edits below apply immediately to all
            runs with per-second HR data.
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => {
                onSave(draft);
                setOpen(false);
              }}
              className="px-3 py-1 rounded bg-blue-500 text-white"
            >
              Save
            </button>
            <button
              onClick={() => setOpen(false)}
              className="px-3 py-1 rounded border border-neutral-300 dark:border-neutral-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
