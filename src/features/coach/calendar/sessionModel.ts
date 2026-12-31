/** Pure helpers for the calendar: step summaries, edit patches and new sessions. */
import { fmtMinutesWords } from '../../../charts/index.ts'
import { ATHLETES } from '../../../app/people.ts'
import { isLive } from '../../../app/mode.ts'
import { useLaree } from '../../../data/store.ts'
import type { PlanChange, UndoEntry } from '../../../data/store.ts'
import { thresholdsOn } from '../../../data/seed/people.ts'
import { DEFAULT_FIRST_START_MIN, DEFAULT_SECOND_START_MIN } from '../../../domain/metrics/compliance.ts'
import { workoutTotals } from '../../../domain/steps.ts'
import type { AthleteId, DayOffset, PlainStep, PlannedWorkout, Sport, Step, Threshold, WorkoutTemplate } from '../../../domain/types.ts'
import { newId } from '../../../data/ids.ts'
import type { Shorthand } from './shorthand.ts'

const KIND_LABEL: Record<PlainStep['kind'], string> = {
  warmup: 'Warm-up',
  steady: 'Steady',
  interval: 'Interval',
  recovery: 'Recovery',
  cooldown: 'Cool-down',
}

function plainText(step: PlainStep): string {
  const amount =
    step.durationS !== undefined
      ? fmtMinutesWords(step.durationS / 60)
      : step.distanceM !== undefined
        ? `${Math.round(step.distanceM) / 1000} km`
        : ''
  const base = `${KIND_LABEL[step.kind]} ${amount}`.trim()
  return step.note ? `${base} (${step.note})` : base
}

/** Steps as one plain sentence, for the editor and the chips. Empty for a free session. */
export function summariseSteps(steps: readonly Step[]): string {
  return steps
    .map((s) => (s.kind === 'repeat' ? `${s.repeat} x (${s.steps.map(plainText).join(', ')})` : plainText(s)))
    .join('; ')
}

export type Half = 'AM' | 'PM'

/** The half of the day a planned session is set for, or null when the coach has not said. */
export function halfOfDay(w: Pick<PlannedWorkout, 'startMinute'>): Half | null {
  if (w.startMinute === undefined) return null
  return w.startMinute < 720 ? 'AM' : 'PM'
}

export interface EditorValues {
  day: DayOffset
  title: string
  sport: Sport
  durationS: number
  stepsSummary: string
  note: string
  keySession: boolean
  half: Half | 'any'
  hidden: boolean
}

export function valuesOf(w: PlannedWorkout): EditorValues {
  return {
    day: w.day,
    title: w.title,
    sport: w.sport,
    durationS: w.plannedDurationS,
    stepsSummary: summariseSteps(w.steps),
    note: w.coachNote ?? '',
    keySession: w.keySession,
    half: halfOfDay(w) ?? 'any',
    hidden: w.hidden === true,
  }
}

/** Hiding needs the server, and there is nobody to hide a person's own training from. */
export const canHide = (athleteId: AthleteId): boolean => isLive && ATHLETES.some((a) => a.id === athleteId && !a.self)

export interface EditorErrors {
  title?: string
  duration?: string
}

export function validate(v: EditorValues): EditorErrors {
  const errors: EditorErrors = {}
  if (v.title.trim() === '') errors.title = 'Give the session a title.'
  if (!(v.durationS > 0)) errors.duration = 'Duration must be more than zero.'
  return errors
}

export function isDirty(a: EditorValues, b: EditorValues): boolean {
  return (
    a.day !== b.day ||
    a.title !== b.title ||
    a.sport !== b.sport ||
    a.durationS !== b.durationS ||
    a.stepsSummary !== b.stepsSummary ||
    a.note !== b.note ||
    a.keySession !== b.keySession ||
    a.half !== b.half ||
    a.hidden !== b.hidden
  )
}

/**
 * The store patch for an edit. Steps are kept as they are unless the summary text changed; then
 * they become one steady step carrying the text. A free session gets its load from the default
 * rule; a session with steps has its load scaled with the duration.
 */
export function buildPatch(w: PlannedWorkout, v: EditorValues): Partial<Omit<PlannedWorkout, 'id' | 'athleteId'>> {
  const original = valuesOf(w)
  const patch: Partial<Omit<PlannedWorkout, 'id' | 'athleteId'>> = {
    title: v.title.trim(),
    sport: v.sport,
    plannedDurationS: v.durationS,
    keySession: v.keySession,
  }
  if (v.hidden !== original.hidden) patch.hidden = v.hidden || undefined
  const note = v.note.trim()
  patch.coachNote = note === '' ? undefined : note
  // Only a changed half replaces the start, so a session set for 07:30 keeps its time.
  if (v.half !== original.half) patch.startMinute = v.half === 'any' ? undefined : START[v.half]
  const summary = v.stepsSummary.trim()
  let steps: Step[] = w.steps
  if (v.stepsSummary !== original.stepsSummary) {
    steps =
      summary === ''
        ? []
        : [{ id: `${w.id}-s1`, kind: 'steady', durationS: v.durationS, note: summary }]
    patch.steps = steps
  }
  if (v.durationS !== w.plannedDurationS || v.sport !== w.sport || steps !== w.steps) {
    if (steps.length === 0) {
      patch.plannedLoad = workoutTotals([], v.sport, {}, { plannedDurationS: v.durationS }).load
    } else if (w.plannedDurationS > 0) {
      patch.plannedLoad = Math.round((w.plannedLoad * v.durationS) / w.plannedDurationS)
    }
    if (w.plannedDistanceM !== undefined && w.plannedDurationS > 0) {
      patch.plannedDistanceM = Math.round((w.plannedDistanceM * v.durationS) / w.plannedDurationS)
    }
  }
  return patch
}

/** The place after an athlete's other sessions of the day. */
export const nextOrder = (planned: readonly PlannedWorkout[], athleteId: AthleteId, day: DayOffset): number =>
  planned.filter((p) => p.athleteId === athleteId && p.day === day).reduce((m, p) => Math.max(m, p.order + 1), 0)

/** A planned session built from a template, with an id no other session uses. */
export function sessionFromTemplate(
  template: WorkoutTemplate,
  planned: readonly PlannedWorkout[],
  athleteId: AthleteId,
  day: DayOffset,
): PlannedWorkout {
  const w: PlannedWorkout = {
    id: newId(),
    athleteId,
    day,
    order: nextOrder(planned, athleteId, day),
    sport: template.sport,
    title: template.name.trim() === '' ? 'Workout' : template.name,
    steps: structuredClone(template.steps),
    plannedDurationS: template.estimatedDurationS,
    plannedLoad: template.estimatedLoad,
    keySession: false,
  }
  if (template.estimatedDistanceM !== undefined) w.plannedDistanceM = template.estimatedDistanceM
  if (template.id && template.id !== 'new') w.sourceTemplateId = template.id
  return w
}

/** A fresh free session: a run of one hour, with an id no other session uses. */
export function newSession(planned: readonly PlannedWorkout[], athleteId: AthleteId, day: DayOffset): PlannedWorkout {
  const durationS = 3600
  return {
    id: newId(),
    athleteId,
    day,
    order: nextOrder(planned, athleteId, day),
    sport: 'run',
    title: 'New run',
    steps: [],
    plannedDurationS: durationS,
    plannedLoad: workoutTotals([], 'run', {}, { plannedDurationS: durationS }).load,
    keySession: false,
  }
}

const START: Record<Half, number> = { AM: DEFAULT_FIRST_START_MIN, PM: DEFAULT_SECOND_START_MIN }

/** Seconds per metre for a distance with no time, when the athlete has no threshold pace yet. */
const EASY_PACE: Record<Sport, number> = { run: 0.36, bike: 0.144, swim: 1.5, strength: 0.36, other: 0.36 }

/** A session written in a notebook box. A distance alone gets its time from the athlete's own pace. */
export function sessionFromShorthand(
  typed: Shorthand,
  planned: readonly PlannedWorkout[],
  thresholds: readonly Threshold[],
  athleteId: AthleteId,
  day: DayOffset,
  half: Half,
): PlannedWorkout {
  const { sport, title, distanceM, note } = typed
  const th = thresholdsOn(athleteId, day, thresholds)
  const knowsPace = sport === 'run' ? th.thresholdPaceSPerKm : sport === 'swim' ? th.cssSPer100m : undefined
  const guess = knowsPace ? workoutTotals([], sport, th, { plannedDistanceM: distanceM }).durationS : (distanceM ?? 0) * EASY_PACE[sport]
  const durationS = typed.durationS ?? Math.max(60, Math.round(guess / 60) * 60)
  return {
    ...newSession(planned, athleteId, day),
    sport,
    title,
    startMinute: START[half],
    plannedDurationS: durationS,
    ...(distanceM === undefined ? {} : { plannedDistanceM: distanceM }),
    ...(note === undefined ? {} : { coachNote: note }),
    plannedLoad: workoutTotals([], sport, th, { plannedDurationS: durationS }).load,
  }
}

/**
 * The changes that give other athletes their own copy of a session, after what they already have that day.
 * shortcut: a copy keeps the time and load, which are off for steps set by distance; work them out again
 * from each athlete's pace if coaches give those to mixed groups.
 */
export function copiesFor(w: PlannedWorkout, athleteIds: readonly AthleteId[], planned: readonly PlannedWorkout[]): PlanChange[] {
  return athleteIds.flatMap((athleteId) => {
    const hidden = w.hidden && canHide(athleteId) ? true : undefined
    const copy = { ...structuredClone(w), id: newId(), athleteId, hidden, order: nextOrder(planned, athleteId, w.day) }
    return addInOrder(copy, planned)
  })
}

/** Adds a session and keeps that athlete's AM before PM. */
export const addInOrder = (w: PlannedWorkout, planned: readonly PlannedWorkout[]): PlanChange[] => [
  { kind: 'add', workout: w },
  ...halvesInOrder([...planned.filter((p) => p.athleteId === w.athleteId && p.day === w.day), w]),
]

/** The moves that put a day's PM sessions after the rest. Every screen lists a day by `order`. */
export function halvesInOrder(day: readonly PlannedWorkout[]): PlanChange[] {
  const sorted = day.toSorted((a, b) => Number(halfOfDay(a) === 'PM') - Number(halfOfDay(b) === 'PM') || a.order - b.order)
  if (sorted.every((w, i) => i === 0 || (sorted[i - 1] as PlannedWorkout).order < w.order)) return []
  return sorted.map((w, order) => ({ kind: 'move', id: w.id, day: w.day, order }))
}

/** The undo step a call just made. Keep it, then hand it to `undoIfLatest`. */
export function latestUndo(): UndoEntry | undefined {
  return useLaree.getState().undoStack.at(-1)
}

/**
 * Run a plan action and return the undo step it pushed. An action that changes nothing pushes no
 * step, and then this returns undefined instead of an older step that belongs to something else.
 */
export function undoStepOf(run: () => void): UndoEntry | undefined {
  const before = latestUndo()
  run()
  const after = latestUndo()
  return after === before ? undefined : after
}

/** Undo that step, but only while it is still the newest one. Compared by identity, not by depth. */
export function undoIfLatest(entry: UndoEntry | undefined): void {
  if (entry && useLaree.getState().undoStack.at(-1) === entry) useLaree.getState().undo()
}
