import { workoutTotals } from './steps.ts';
import type { LoadThresholds } from './metrics/load.ts';
import type { PlainStep, PlannedWorkout, StepTarget } from './types.ts';

/** What a run can be swapped for. */
export type CrossSport = 'bike' | 'swim';

export const isCrossSport = (sport: string | null | undefined): sport is CrossSport => sport === 'bike' || sport === 'swim';

/** A running target as effort out of 10: a runner often has no power or swim threshold to aim at. */
function effortOf(target: StepTarget): StepTarget {
  if (target.kind === 'rpe') return target;
  const mid = (target.low + target.high) / 2;
  // Upper edge of each effort band. Heart rate runs higher than pace for the same easy effort.
  const edges = target.kind === 'pctLthr' ? [82, 89, 95, 101] : [81, 89, 96, 103];
  const passed = edges.filter((edge) => mid >= edge).length;
  const low = [3, 4, 6, 7, 8][passed] as number;
  return { kind: 'rpe', low, high: low + 1 };
}

/** Makes the running pace the measure for the step timed beside it. One second long. */
const PACED: PlainStep = { id: 'paced', kind: 'steady', durationS: 1, target: { kind: 'pctThresholdPace', low: 100, high: 100 } };

/** How long a step by distance takes as a run. Steps with an effort or no target go at the usual pace for their kind. */
function runTime({ target, ...step }: PlainStep, targeted: boolean, th: LoadThresholds): number {
  if (!th.thresholdPaceSPerKm) return (step.distanceM ?? 0) * 0.36;
  if (!targeted) return workoutTotals([step], 'run', th).durationS;
  const pct = target?.kind === 'pctThresholdPace' || target?.kind === 'pctLthr' ? { target } : {};
  return workoutTotals([PACED, { ...step, ...pct }], 'run', th).durationS - 1;
}

/** Distances mean nothing across sports, so a step by distance becomes the time the run would take. */
function timed(step: PlainStep, targeted: boolean, th: LoadThresholds): PlainStep {
  const { distanceM: _, target, durationS, ...rest } = step;
  return {
    ...rest,
    durationS: durationS ?? Math.max(5, Math.round(runTime(step, targeted, th) / 5) * 5),
    ...(target ? { target: effortOf(target) } : {}),
  };
}

/** The changes that turn a planned run into a ride or swim of the same time, shape and load. */
export function swapRun(run: PlannedWorkout, to: CrossSport, th: LoadThresholds): Partial<Omit<PlannedWorkout, 'id' | 'athleteId'>> {
  const targeted = run.steps.flatMap((s) => (s.kind === 'repeat' ? s.steps : [s])).some((s) => s.target);
  return {
    sport: to,
    title: run.title.replace(/^run:/i, to === 'bike' ? 'Bike:' : 'Swim:').replace(/\brun\b/i, to === 'bike' ? 'ride' : 'swim'),
    steps: run.steps.map((s) => (s.kind === 'repeat' ? { ...s, steps: s.steps.map((c) => timed(c, targeted, th)) } : timed(s, targeted, th))),
    plannedDistanceM: undefined,
    sourceTemplateId: undefined,
  };
}
