import { bestPowerCurve, bestRunCurve, RUN_DISTANCES_M, runBestWithoutStream } from './curves.ts';
import type { LoadThresholds } from './load.ts';
import { timeInZones, timeInZonesFromAverage } from './zones.ts';
import type { ActivitySummary, Sport, StreamDigest } from '../types.ts';

/** The per-second readings a digest is worked out from. Arrays may hold NaN where a reading is missing. */
export interface DigestStream {
  powerW?: ArrayLike<number> | undefined;
  hrBpm?: ArrayLike<number> | undefined;
  /** Metres per second. */
  speedMps?: ArrayLike<number> | undefined;
  /** Cumulative metres, one more reading than there are seconds. */
  distanceM?: ArrayLike<number> | undefined;
}

const list = (a: ArrayLike<number>): number[] => Array.from(a);

/** The readings, when at least one of them is a real number. A channel of gaps only is no signal. */
function usable(a: ArrayLike<number> | undefined): number[] | null {
  if (!a) return null;
  const xs = list(a);
  return xs.some((v) => Number.isFinite(v)) ? xs : null;
}

/** Seconds in zones 1 to 5 by the best signal the sport has, or null with no usable signal or threshold. */
function fiveZones(sport: Sport, stream: DigestStream, th: LoadThresholds): number[] | null {
  // A signal is chosen only when it has a reading: a power or speed channel of gaps only falls
  // back to heart rate, and with no usable signal at all there are no zones.
  const power = sport === 'bike' && th.ftp ? usable(stream.powerW) : null;
  const speed = sport === 'run' || sport === 'swim' ? usable(stream.speedMps) : null;
  const hr = th.lthr ? usable(stream.hrBpm) : null;
  let secs: number[] | null = null;
  if (power && th.ftp) secs = timeInZones('power', power, th.ftp);
  else if (sport === 'run' && speed && th.thresholdPaceSPerKm) secs = timeInZones('runPace', speed, 1000 / th.thresholdPaceSPerKm);
  else if (sport === 'swim' && speed && th.cssSPer100m) secs = timeInZones('swim', speed, 100 / th.cssSPer100m);
  else if (hr && th.lthr) secs = timeInZones('heartRate', hr, th.lthr);
  return secs && toFive(secs);
}

/** Zones 1 to 5, with everything above zone 5 counted in it. */
function toFive(secs: readonly number[]): number[] {
  const five = secs.slice(0, 5);
  while (five.length < 5) five.push(0);
  five[4] = (five[4] ?? 0) + secs.slice(5).reduce((x, y) => x + y, 0);
  return five;
}

/** The digest of an activity with no per-second readings: all of it in the zone of its average, and a race distance as a best. */
export function summaryDigest(sport: Sport, s: ActivitySummary, th: LoadThresholds): StreamDigest {
  const all = (system: Parameters<typeof timeInZonesFromAverage>[0], average: number, threshold: number) =>
    toFive(timeInZonesFromAverage(system, average, s.durationS, threshold));
  let zones: number[] | null = null;
  if (sport === 'bike' && s.avgPowerW && th.ftp) zones = all('power', s.avgPowerW, th.ftp);
  else if (sport === 'run' && s.avgSpeedMps && th.thresholdPaceSPerKm) zones = all('runPace', s.avgSpeedMps, 1000 / th.thresholdPaceSPerKm);
  else if (sport === 'swim' && s.avgSpeedMps && th.cssSPer100m) zones = all('swim', s.avgSpeedMps, 100 / th.cssSPer100m);
  else if (s.avgHr && th.lthr) zones = all('heartRate', s.avgHr, th.lthr);
  const { distanceM } = s;
  const run =
    sport === 'run' && distanceM !== undefined
      ? Object.fromEntries(Object.entries(RUN_DISTANCES_M).map(([k, d]) => [k, runBestWithoutStream(distanceM, s.durationS, d)]))
      : null;
  return { zones, power: null, run };
}

/**
 * What the analytics charts need from one activity's detailed stream: time in zones and best efforts.
 * Small enough to store with an imported activity, whose stream itself is not kept.
 */
export function streamDigest(sport: Sport, stream: DigestStream, th: LoadThresholds): StreamDigest {
  // Best efforts from a power channel with no reading would all be zero, so there are none.
  const power = sport === 'bike' ? usable(stream.powerW) : null;
  return {
    zones: fiveZones(sport, stream, th),
    power: power ? bestPowerCurve(power) : null,
    run:
      sport === 'run' && stream.distanceM
        ? Object.fromEntries(
            Object.entries(bestRunCurve(list(stream.distanceM))).map(([k, v]) => [k, v ? v.timeS : null]),
          )
        : null,
  };
}
