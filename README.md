# Running Analytics

Personal running analytics with no third-party subscription. Drop in your
Apple Health `export.xml` (best fidelity) **or** your Strava `activities.csv`
(works on any platform) and get charts Apple Fitness and free Strava don't
show: aerobic efficiency, training monotony, ACWR, time-in-zone distribution,
running economy, and more.

Everything runs in the browser — no file, sample, or summary leaves your
machine. Cached parsing means you only upload once.

## Running locally

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

## Build / deploy

```bash
npm run build      # outputs to dist/
npm run preview    # serves the production build locally
```

Deploy to Vercel by connecting the repo — `vercel.json` already configures
the framework as Vite. The free tier is plenty for personal use.

## Importing data

You can upload just one source or both. When both are uploaded:

- **Strava values take precedence per field** and Apple Health fills any
  fields Strava lacks.
- **Time-in-zone is the one exception** — Apple Health's per-second HR data
  (or `HKWorkoutZoneScore` samples) is used whenever available, since
  Strava's CSV only encodes one zone per run via average HR.
- VO₂max comes from Apple Health (Strava doesn't track it).

Runs found in both sources are matched by start time (10-minute tolerance).
Strava-only and Apple-only runs are also kept.

### Apple Health (highest fidelity)

1. Open the **Health** app on your iPhone.
2. Tap your profile photo (top right).
3. Scroll to the bottom and tap **Export All Health Data**.
4. AirDrop or share the resulting `.zip` to whichever device you'll run this
   on, then unzip it.
5. Drop the `export.xml` from inside the zip onto the upload zone.

Exports can be 100s of MB to multiple GB — the parser streams the file so
multi-year exports won't crash the tab. You get per-second HR, Apple Watch
zone scores, VO₂max estimates, and Effort scores.

### Strava (works without an iOS device)

1. Sign in at [strava.com](https://strava.com) on a desktop browser.
2. Go to **Settings → My Account → Download or Delete Your Account**.
3. Click **Get Started → Request Archive**. Strava emails you a download
   link, usually within an hour.
4. Unzip the archive and drop `activities.csv` onto the upload zone.

Strava's CSV is one row per activity — much smaller than Apple Health, but
without per-second HR streams. As a result, time-in-zone is approximated by
classifying each run's average HR into a single zone. VO₂max isn't included.
Perceived Exertion (when you've logged it) acts as the Effort score.

## What the charts mean

- **HR vs Pace (Aerobic Efficiency)** — easy runs only (Effort ≤ 6). A
  downward regression slope means you're running faster at the same heart
  rate over time.
- **Weekly Mileage & Monotony** — bars are weekly km; the green line is
  monotony (mean daily load / std dev). Weeks above 2.0 are flagged amber.
- **Time in Zone** — box plot per zone of weekly minutes spent there.
  Sources zone assignments from Apple Watch's `HKWorkoutZoneScore` samples
  when present, falling back to user-set HR thresholds otherwise.
- **Pace & Cadence Over Time** — dual-axis with 8-run rolling averages.
- **ACWR** — 7-day acute ÷ 28-day chronic load. Sweet spot 0.8–1.3, risk
  zone above 1.5 (shaded red).
- **VO₂max Trend** — Apple Watch estimates with rolling-average trend.
  Hides the trend line when fewer than 8 samples exist.
- **Running Economy** — meters per heartbeat. The rolling average filters
  out terrain and weather noise.
- **Long Run Progression** — longest run per week with average HR overlay.

## Tech

- Vite + React + TypeScript
- Recharts (with a custom SVG box plot for time-in-zone)
- Tailwind CSS, system dark mode
- Streaming line-oriented XML parser (no DOM, no full-file load)
- LocalStorage for parse-result caching and zone settings
- No backend, no analytics SDKs

## Notes & limits

- Effort scores require watchOS 11+ on Apple Watch Series 4 or newer. Older
  runs without an Effort score are excluded from aerobic-efficiency analysis;
  the dashboard surfaces the count.
- HR-zone classification uses Apple's `HKWorkoutZoneScore` samples when the
  export includes them; otherwise it falls back to user-defined thresholds
  (settings panel under the date filter). Threshold changes apply on the
  next upload.
- Re-uploading replaces the cached parse result.
