import { describe, expect, it } from 'vitest';
import { matchWorkouts } from './metrics/compliance.ts';
import { swapRun } from './swap.ts';
import type { Activity, PlannedWorkout } from './types.ts';

const run: PlannedWorkout = {
  id: 'w1',
  athleteId: 'a',
  day: 3,
  order: 0,
  sport: 'run',
  title: 'Run: Long run',
  plannedDurationS: 3600,
  plannedDistanceM: 12_000,
  plannedLoad: 70,
  keySession: true,
  steps: [
    { id: 's1', kind: 'warmup', durationS: 900, target: { kind: 'pctThresholdPace', low: 70, high: 78 } },
    {
      id: 's2',
      kind: 'repeat',
      repeat: 4,
      steps: [
        { id: 's2a', kind: 'interval', distanceM: 1000, target: { kind: 'pctThresholdPace', low: 98, high: 102 } },
        { id: 's2b', kind: 'recovery', durationS: 120 },
      ],
    },
  ],
};
const act = (id: string, sport: Activity['sport'], over: Partial<Activity> = {}) =>
  ({ id, athleteId: 'a', day: 3, startMinute: 400, sport, ...over }) as Activity;

describe('swapRun', () => {
  it('keeps time, load and shape, and turns pace and distance into effort and time', () => {
    const ride = { ...run, ...swapRun(run, 'bike', { thresholdPaceSPerKm: 240 }) };
    expect(ride).toMatchObject({ id: 'w1', sport: 'bike', title: 'Bike: Long ride', plannedDurationS: 3600, plannedLoad: 70, keySession: true });
    expect(ride.plannedDistanceM).toBeUndefined();
    expect(ride.steps).toEqual([
      { id: 's1', kind: 'warmup', durationS: 900, target: { kind: 'rpe', low: 3, high: 4 } },
      {
        id: 's2',
        kind: 'repeat',
        repeat: 4,
        steps: [
          { id: 's2a', kind: 'interval', durationS: 240, target: { kind: 'rpe', low: 7, high: 8 } },
          { id: 's2b', kind: 'recovery', durationS: 120 },
        ],
      },
    ]);
  });
  it('times a step by distance as part of the run, whatever its own target', () => {
    const km = (over: object) => ({ id: 'k', kind: 'recovery' as const, distanceM: 1000, ...over });
    const time = (steps: PlannedWorkout['steps']) =>
      swapRun({ ...run, steps }, 'bike', { thresholdPaceSPerKm: 240, lthr: 170 }).steps!.map((s) => s.kind !== 'repeat' && s.durationS);
    const warm = run.steps[0]!;
    expect(time([warm, km({ target: { kind: 'pctLthr', low: 80, high: 80 } })])).toEqual([900, 300]);
    for (const over of [{}, { target: { kind: 'rpe', low: 3, high: 4 } }]) {
      const [, s] = time([warm, km(over)]);
      expect(s).toBeGreaterThan(240);
      expect(s).toBeLessThan(600);
    }
    expect(time([km({})])).toEqual([300]);
  });
  it('gives a step by distance a time even with no threshold pace', () => {
    const swim = swapRun(run, 'swim', {});
    expect(swim.title).toBe('Swim: Long swim');
    expect(JSON.stringify(swim.steps)).toContain('"durationS":360');
    expect(JSON.stringify(swim.steps)).not.toContain('distanceM');
  });
});

describe('matching a swapped run', () => {
  const pairs = (acts: Activity[], planned = [run]) => matchWorkouts(planned, acts).pairs;
  it('counts the ride for the run, ahead of another run that day', () => {
    expect(pairs([act('r', 'run'), act('b', 'bike', { loggedFor: 'w1' })])).toEqual([{ plannedId: 'w1', activityId: 'b' }]);
  });
  it('ignores a link to another day or athlete', () => {
    expect(pairs([act('b', 'bike', { loggedFor: 'w1', day: 4 })])).toEqual([]);
    expect(pairs([act('b', 'bike', { loggedFor: 'w1', athleteId: 'z' })])).toEqual([]);
  });
  it('does not also use the ride for a planned ride', () => {
    const ride: PlannedWorkout = { ...run, id: 'w2', sport: 'bike' };
    expect(pairs([act('b', 'bike', { loggedFor: 'w1' })], [run, ride])).toEqual([{ plannedId: 'w1', activityId: 'b' }]);
  });
});
