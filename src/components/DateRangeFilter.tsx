interface Props {
  fromIso: string | null;
  toIso: string | null;
  minIso: string;
  maxIso: string;
  onChange: (from: string | null, to: string | null) => void;
}

export function DateRangeFilter({
  fromIso,
  toIso,
  minIso,
  maxIso,
  onChange,
}: Props) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <label className="text-neutral-500 dark:text-neutral-400">From</label>
      <input
        type="date"
        value={fromIso ?? minIso}
        min={minIso}
        max={maxIso}
        onChange={(e) => onChange(e.target.value || null, toIso)}
        className="rounded border border-neutral-300 dark:border-neutral-700 bg-transparent px-2 py-1"
      />
      <label className="text-neutral-500 dark:text-neutral-400">to</label>
      <input
        type="date"
        value={toIso ?? maxIso}
        min={minIso}
        max={maxIso}
        onChange={(e) => onChange(fromIso, e.target.value || null)}
        className="rounded border border-neutral-300 dark:border-neutral-700 bg-transparent px-2 py-1"
      />
      <button
        onClick={() => onChange(null, null)}
        className="text-xs text-blue-600 dark:text-blue-400 hover:underline ml-1"
      >
        Reset
      </button>
    </div>
  );
}
