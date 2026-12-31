/**
 * What Today shows, worked out from the selectors. Pure: no React. The selectors do the matching,
 * the scoring and the lap; this file only decides which state the screen is in and words it.
 */
import { selectAthleteDay, selectProgress, selectWeek } from '../../../data/selectors.ts'
import type { AthleteDay, PlannedItem } from '../../../data/selectors.ts'
import type { LareeData } from '../../../data/store.ts'
import type { LapState } from '../../../domain/gamification.ts'
import type { LoadThresholds } from '../../../domain/metrics/load.ts'
import { weekOfDay } from '../../../domain/time.ts'
import type { AthleteId, DayOffset, PhaseKind, PlainStep, Race, Sport, Step } from '../../../domain/types.ts'
import type { SportKey } from '../../../ui/core/index.ts'
import { distanceLabel, durationLabel, KIND_LABEL, targetText } from '../workout/targets.ts'

/**
 * - `first-time`: nothing has ever been planned or logged for this athlete.
 * - `nothing-planned`: the coach has not planned this week at all.
 * - `rest`: the week has a plan and today is left free on purpose.
 * - `sessions`: one or more sessions are planned today.
 */
export type TodayKind = 'first-time' | 'nothing-planned' | 'rest' | 'sessions' | 'withheld'

export interface TodayModel {
  kind: TodayKind
  day: DayOffset
  today: AthleteDay
  /** Yesterday's sessions that ended unlogged. They can still be logged. */
  missed: PlannedItem[]
  tomorrow: AthleteDay
  /** Tomorrow's week has a plan, so an empty tomorrow is a rest day rather than "not planned yet". */
  tomorrowPlanned: boolean
  /** Every session this week is still hidden: the lap would say there is no plan. */
  weekWithheld: boolean
  lap: LapState
  race: Race | undefined
  /** Days to that race in its last week, 0 on the day itself; null when it is further off. */
  raceDays: number | null
  /** The training phase this week sits in, if the plan has one. */
  phase: PhaseKind | undefined
}

export function todayModel(data: LareeData, athleteId: AthleteId, day: DayOffset): TodayModel {
  const today = selectAthleteDay(data, athleteId, day, day)
  const yesterday = selectAthleteDay(data, athleteId, day - 1, day)
  const tomorrow = selectAthleteDay(data, athleteId, day + 1, day)
  const week = selectWeek(data, athleteId, weekOfDay(day), day)
  const nextWeek = weekOfDay(day + 1) === week.week ? week : selectWeek(data, athleteId, weekOfDay(day + 1), day)
  const progress = selectProgress(data, athleteId, day)
  const fresh =
    !data.withheld?.some((w) => w.athleteId === athleteId) &&
    !data.planned.some((w) => w.athleteId === athleteId) && !data.activities.some((a) => a.athleteId === athleteId)

  const daysToRace = progress.nextRace ? progress.nextRace.day - day : -1

  let kind: TodayKind
  if (fresh) kind = 'first-time'
  else if (today.planned.length > 0) kind = 'sessions'
  else if (today.withheld.length > 0) kind = 'withheld'
  else if (week.unplanned) kind = 'nothing-planned'
  else kind = 'rest'

  return {
    kind,
    day,
    today,
    missed: yesterday.planned.filter((p) => p.evaluation?.status === 'missed'),
    tomorrow,
    tomorrowPlanned: !nextWeek.unplanned,
    weekWithheld: !week.unplanned && week.days.every((d) => d.planned.length === 0),
    lap: progress.lap,
    race: progress.nextRace,
    raceDays: daysToRace >= 0 && daysToRace <= 7 ? daysToRace : null,
    phase: week.phase?.kind,
  }
}

// ------------------------------------------------------------------ words

export { sessionName, sportName } from '../../shared/activity/format.ts'

export const PHASE_LABEL: Record<PhaseKind, string> = {
  base: 'Base phase',
  build: 'Build phase',
  peak: 'Peak phase',
  taper: 'Taper',
  race: 'Race week',
  recovery: 'Recovery',
}

/** The sport mark's key, or null for "other", which has no glyph. */
export function sportKey(sport: Sport): SportKey | null {
  return sport === 'other' ? null : sport
}

/** "55 min" or "1 h 30 min". */
export function durationWords(seconds: number): string {
  return durationLabel(Math.max(0, Math.round(seconds / 60)) * 60)
}

function sizeOf(step: PlainStep): string {
  if (step.durationS !== undefined) return durationLabel(step.durationS)
  if (step.distanceM !== undefined) return distanceLabel(step.distanceM)
  return ''
}

function targetOf(step: PlainStep, th: LoadThresholds): string | null {
  if (!step.target) return null
  const t = targetText(step.target, th)
  return t.absolute ?? t.basis
}

/** "10 min at 4:25-4:39 /km", in the athlete's own numbers. */
function amountOf(step: PlainStep, th: LoadThresholds): string {
  const target = targetOf(step, th)
  return [sizeOf(step), target].filter(Boolean).join(' at ')
}

/** The session at a glance, one line a step: "Warm-up, 10 min", "3 times, 10 min at 4:25-4:39 /km, 2 min". */
export function stepLines(steps: readonly Step[], th: LoadThresholds): { id: string; what: string; amount: string }[] {
  return steps.map((s) =>
    s.kind === 'repeat'
      ? { id: s.id, what: `${s.repeat} times`, amount: s.steps.map((c) => (c.kind === 'recovery' ? `${amountOf(c, th)} easy` : amountOf(c, th))).join(', ') }
      : { id: s.id, what: KIND_LABEL[s.kind], amount: amountOf(s, th) },
  )
}

/** "Tasik Olympic Tri. B race. In 4 weeks." */
export function raceLine(race: Race, day: DayOffset): string {
  const days = race.day - day
  let when: string
  if (days <= 0) when = 'Today'
  else if (days === 1) when = 'Tomorrow'
  else if (days < 14) when = `In ${days} days`
  else when = `In ${Math.round(days / 7)} weeks`
  return `${race.name}. ${race.priority} race. ${when}.`
}
