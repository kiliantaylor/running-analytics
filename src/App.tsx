import { useEffect, useState } from "react";
import type { ParseResult, ZoneThresholds } from "./types";
import type { Units } from "./lib/units";
import { Upload } from "./components/Upload";
import { Dashboard } from "./components/Dashboard";
import {
  clearParseResult,
  loadExcludeIndoor,
  loadParseResult,
  loadThresholds,
  loadUnits,
  saveExcludeIndoor,
  saveParseResult,
  saveThresholds,
  saveUnits,
} from "./lib/storage";
import { defaultThresholds, FALLBACK_THRESHOLDS } from "./lib/zones";

// Default to imperial if the browser locale strongly suggests the US, else
// metric. The user toggle persists, so this only matters on first visit.
function detectDefaultUnits(): Units {
  try {
    const locale =
      typeof navigator !== "undefined" ? navigator.language ?? "" : "";
    return /^en-US\b/.test(locale) ? "imperial" : "metric";
  } catch {
    return "metric";
  }
}

export default function App() {
  const [parseResult, setParseResult] = useState<ParseResult | null>(null);
  const [thresholds, setThresholds] = useState<ZoneThresholds>(
    FALLBACK_THRESHOLDS,
  );
  const [units, setUnits] = useState<Units>(detectDefaultUnits());
  const [excludeIndoor, setExcludeIndoor] = useState(false);
  // Track whether the user has explicitly set their own thresholds — if so,
  // we don't overwrite them on parse.
  const [userOverrodeThresholds, setUserOverrodeThresholds] = useState(false);

  useEffect(() => {
    const t = loadThresholds();
    if (t) {
      setThresholds(t);
      setUserOverrodeThresholds(true);
    }
    const u = loadUnits();
    if (u) setUnits(u);
    setExcludeIndoor(loadExcludeIndoor());
    const r = loadParseResult();
    if (r) {
      setParseResult(r);
      if (!t) setThresholds(defaultThresholds(r.profile));
    }
  }, []);

  const handleUnits = (u: Units) => {
    saveUnits(u);
    setUnits(u);
  };

  const handleExcludeIndoor = (v: boolean) => {
    saveExcludeIndoor(v);
    setExcludeIndoor(v);
  };

  const handleParsed = (r: ParseResult) => {
    saveParseResult(r);
    setParseResult(r);
    if (!userOverrodeThresholds) {
      setThresholds(defaultThresholds(r.profile));
    }
  };

  const handleReset = () => {
    clearParseResult();
    setParseResult(null);
  };

  const handleThresholds = (t: ZoneThresholds) => {
    saveThresholds(t);
    setThresholds(t);
    setUserOverrodeThresholds(true);
  };

  if (!parseResult) {
    return <Upload thresholds={thresholds} onParsed={handleParsed} />;
  }

  return (
    <Dashboard
      parseResult={parseResult}
      thresholds={thresholds}
      onThresholdsChange={handleThresholds}
      units={units}
      onUnitsChange={handleUnits}
      excludeIndoor={excludeIndoor}
      onExcludeIndoorChange={handleExcludeIndoor}
      onReset={handleReset}
    />
  );
}
