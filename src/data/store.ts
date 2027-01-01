/**
 * The prototype's database: one zustand store, saved on the device under `laree:v1`.
 * Only stored items live here. Derived numbers (Fitness, Fatigue, Form, Ramp, compliance, the
 * streak, the lap) come from selectors.ts and are never stored.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { canTurnOff, canTurnOn } from '../ai/consent.ts'
import { ATHLETE_IDS, personName } from '../app/people.ts'
import { isLive } from '../app/mode.ts'
import { useViewer } from '../app/viewer.ts'
import { acknowledgeFlag, addFlagNote, flagsOf, resolveFlag, stepFlags, undoFlagAction } from '../domain/flags.ts'
import type { AthleteData, FlagLifecycle, FlagsState } from '../domain/flags.ts'
import type { BadgeSeen, WeekExcuse } from '../domain/gamification.ts'
import { evaluateCompliance } from '../domain/metrics/compliance.ts'
import { currentLoad } from '../domain/metrics/load.ts'
import { derivePhases } from '../domain/plan.ts'
import type { DeriveOptions } from '../domain/plan.ts'
import { runtimeStartEpochDay, today as clockToday, weekOfDay, weekRange } from '../domain/time.ts'
import type {
  Activity,
  AthleteId,
  Badge,
  CheckIn,
  DayOffset,
  Kudos,
  PersonId,
  Phase,
  PlannedWorkout,
  Race,
  Settings,
  Threshold,
  ThresholdKind,
  ThresholdSource,
  WorkoutTemplate,
  WithheldSession,
} from '../domain/types.ts'
import { createDeviceStorage, deviceCopySaved } from './deviceCopy.ts'
import { migrate, STORE_VERSION } from './migrations.ts'
import {
  createLareeStorage,
  isSavedDataUnreadable,
  clearAiWithdrawn,
  isStorageFailed,
  noteAiWithdrawn,
  onStorageStatus,
  readAiWithdrawn,
  readAiWithdrawnSessionOnly,
  STORE_KEY,
} from './persist.ts'
import { freshData } from './freshData.ts'
import { earnedAwards, selectFitnessSeries } from './selectors.ts'
import { settingsOf } from '../domain/settings.ts'
import { newId } from './ids.ts'
import { thresholdsOn } from './seed/people.ts'
import { TEMPLATES } from './seed/templates.ts'

/** Everything that is saved. */
export interface LareeData {
  thresholds: Threshold[]
  races: Race[]
  phases: Phase[]
  templates: WorkoutTemplate[]
  planned: PlannedWorkout[]
  /** Sessions the coach has not shown this athlete yet. Missing in the demo and in older copies. */
  withheld?: WithheldSession[]
  activities: Activity[]
  checkIns: CheckIn[]
  /** Flag lifecycle records per athlete: severity, status, notes, quiet rules. */
  flagsState: Record<AthleteId, FlagsState>
  kudos: Kudos[]
  badges: Badge[]
  badgeSeen: BadgeSeen
  excuses: WeekExcuse[]
  /** Days an athlete chose "Not today" on the check-in prompt. Recorded as no check-in. */
  skippedCheckIns: Array<{ athleteId: AthleteId; day: DayOffset }>
  /** The coach's note on an activity, by activity id. Only the coach writes it. */
  activityNotes: Record<string, string>
  /** Preferences and AI consent, per person. Each person's `aiConsent` is one consent layer. */
  settings: Record<PersonId, Settings>
  /** Unsaved sheet and builder drafts, by key. */
  drafts: Record<string, unknown>
  /** Small preferences: calendar range, analytics range, roster sort. */
  prefs: Record<string, string | number | boolean>
}

/** One change to the plan. A batch of these applies, and undoes, as one step. */
export type PlanChange =
  | { kind: 'add'; workout: PlannedWorkout }
  | { kind: 'update'; id: string; patch: Partial<Omit<PlannedWorkout, 'id' | 'athleteId'>> }
  | { kind: 'move'; id: string; day: DayOffset; order?: number }
  | { kind: 'delete'; id: string }

/** One undo step: how to put the plan back after a batch of changes. */
export interface UndoEntry {
  label: string
  /** The rows as they were before, for every workout the batch changed or deleted. */
  before: PlannedWorkout[]
  /** Ids of workouts the batch added; undo removes them. */
  added: string[]
  athleteIds: AthleteId[]
}

interface Persisted {
  data: LareeData
  anchor: number
}

export interface LareeState extends Persisted {
  /** Not saved: browser storage is unavailable or full. */
  storageFailed: boolean
  /**
   * Not saved: whose "turn AI off" ('coach' or an athlete id) could not be saved for good, so a
   * reload could turn it back on. A screen says so, about its own owner, instead of the usual
   * confirmation.
   */
  aiUnsavedOwners: string[]
  /** Not saved: the banner was dismissed for this visit. */
  bannerDismissed: boolean
  /** Not saved: saved text was found but could not be used. */
  unreadable: boolean
  /** Not saved: undo covers this visit only. */
  undoStack: UndoEntry[]

  /** Save an activity, re-match the plan, re-run the flag rules and award badges. */
  logActivity: (activity: Activity) => void
  moveWorkout: (id: string, day: DayOffset, order?: number) => void
  /** Apply several plan changes as one undo step. Returns the ids of the workouts it added. */
  applyPlanChanges: (changes: readonly PlanChange[], label: string) => string[]
  deletePlanned: (id: string) => void
  /** Undo the latest plan change: a move, an add, a delete or a whole batch. */
  undo: () => void
  saveTemplate: (template: WorkoutTemplate) => void
  /** Save the day's check-in, re-run the flag rules and award badges. */
  saveCheckIn: (checkIn: CheckIn) => void
  /** "Not today": the athlete skips the prompt. Recorded as no check-in. */
  skipCheckIn: (athleteId: AthleteId, day?: DayOffset) => void
  /** Re-match activities, re-run the flag rules and award badges for these athletes, as after any change. */
  resettle: (athleteIds: readonly AthleteId[]) => void
  acknowledgeFlag: (flagId: string, athleteId: AthleteId, day?: DayOffset) => void
  resolveFlag: (flagId: string, athleteId: AthleteId, note?: string, day?: DayOffset) => void
  addFlagNote: (flagId: string, athleteId: AthleteId, text: string, day?: DayOffset) => void
  /**
   * Undo one acknowledge or resolve on one flag: `after` is how the action left it, `before` how
   * it was. False, with nothing changed, when the flag has changed since.
   */
  undoFlagAction: (athleteId: AthleteId, flagId: string, before: FlagLifecycle, after: FlagLifecycle, unquiet: boolean) => boolean
  sendKudos: (input: { athleteId: AthleteId; activityId?: string; message?: string }, day?: DayOffset) => void
  /** The athlete has seen these kudos (default: all of theirs). */
  markKudosSeen: (athleteId: AthleteId, kudosIds?: readonly string[]) => void
  /** Add or change the coach's note on an activity. A blank note removes it. */
  setActivityCoachNote: (activityId: string, note: string) => void
  changeThreshold: (
    athleteId: AthleteId,
    kind: ThresholdKind,
    value: number,
    effectiveFromDay: DayOffset,
    source?: Extract<ThresholdSource, 'test' | 'coachEdit'>,
  ) => void
  /** Add a race. Returns its id. */
  addRace: (race: Omit<Race, 'id'>) => string
  updateRace: (id: string, patch: Partial<Omit<Race, 'id' | 'athleteId'>>) => void
  deleteRace: (id: string) => void
  /** Replace all of an athlete's phases. */
  setPhases: (athleteId: AthleteId, phases: Phase[]) => void
  /** Derive an athlete's phases back from an A race and replace theirs. B and C races change nothing. */
  derivePhasesFromRace: (raceId: string, options?: DeriveOptions) => Phase[]
  /** The badge moment has been shown: mark these awards (default: all of the athlete's) as seen. */
  markBadgesSeen: (athleteId: AthleteId, badgeIds?: readonly string[]) => void
  /**
   * Turn one consent layer on or off. Turning on needs the owner to be the viewer: the coach can
   * never turn AI on for an athlete (docs/spec/ai.md 2.1). Turning off is open to the owner and,
   * for an athlete, to the coach (2.2). Returns false when the change is refused.
   */
  setAiConsent: (owner: PersonId, on: boolean) => boolean
  /** Preferences. AI consent has its own action. */
  setSettings: (owner: PersonId, patch: Partial<Omit<Settings, 'owner' | 'aiConsent'>>) => void
  setDraft: (key: string, value: unknown) => void
  clearDraft: (key: string) => void
  setPref: (key: string, value: string | number | boolean) => void
  dismissStorageBanner: () => void
  /** Restore the seed exactly, and send the viewer back to the role picker (IA 7.8). */
  reset: () => void
}

/**
 * The live app before the account's data arrives: no people's records, only the built-in library.
 * The built-in templates are shared, not copied, so the sync can tell them from the coach's own.
 */
export function emptyLiveData(): LareeData {
  return {
    thresholds: [], races: [], phases: [], templates: [...TEMPLATES], planned: [], activities: [],
    checkIns: [], flagsState: {}, kudos: [], badges: [], badgeSeen: {}, excuses: [],
    skippedCheckIns: [], activityNotes: {}, settings: {}, drafts: {}, prefs: {},
  }
}

/** Where the live app keeps its offline copy of the account's data. */
export const LIVE_STORE_KEY = 'laree:live:v1'

const ARRAYS = [
  'thresholds', 'races', 'phases', 'templates', 'planned', 'activities',
  'checkIns', 'kudos', 'badges', 'excuses',
] as const

function isUsable(d: unknown): d is LareeData {
  if (typeof d !== 'object' || d === null) return false
  const r = d as Record<string, unknown>
  if (!ARRAYS.every((k) => Array.isArray(r[k]))) return false
  for (const k of ['flagsState', 'badgeSeen', 'settings'] as const) {
    if (typeof r[k] !== 'object' || r[k] === null) return false
  }
  const fs = r['flagsState'] as Record<string, unknown>
  // The live roster loads after the saved copy, and a new athlete has no flag state yet.
  if (isLive) return true
  return ATHLETE_IDS.every((id) => typeof fs[id] === 'object' && fs[id] !== null)
}

/**
 * Consent withdrawn while the main save was failing stays withdrawn after a reload.
 * Also says which owners the notes had to turn off: the main save still holds their old choice.
 */
function withAiWithdrawals(data: LareeData): { data: LareeData; withdrawn: PersonId[] } {
  const owners = readAiWithdrawn().filter((o): o is PersonId => data.settings[o]?.aiConsent === true)
  if (owners.length === 0) return { data, withdrawn: [] }
  const settings = { ...data.settings }
  for (const o of owners) settings[o] = { ...settingsOf(settings, o), aiConsent: false }
  return { data: { ...data, settings }, withdrawn: owners }
}

/** One athlete's flag records after `change`. */
const changeFlags = (data: LareeData, athleteId: AthleteId, change: (state: FlagsState) => FlagsState): Pick<LareeData, 'flagsState'> => ({
  flagsState: { ...data.flagsState, [athleteId]: change(flagsOf(data.flagsState, athleteId)) },
})

/** Run the rules for one athlete on one day, the way the seed did, and return the new flag data. */
function runFlags(data: LareeData, athleteId: AthleteId, day: DayOffset): Pick<LareeData, 'flagsState'> {
  const { firstDay, lastDay } = weekRange(weekOfDay(day))
  const planned = data.planned.filter((w) => w.athleteId === athleteId)
  const weekPlan = planned.filter((w) => w.day >= firstDay && w.day <= lastDay)
  const acts = data.activities.filter((a) => a.athleteId === athleteId)
  const weekActs = acts.filter((a) => a.day >= firstDay && a.day <= lastDay && a.day <= day)
  const ev = evaluateCompliance(weekPlan, weekActs, day, data.withheld?.filter((w) => w.athleteId === athleteId))
  const input: AthleteData = {
    name: personName(athleteId),
    checkIns: data.checkIns.filter((c) => c.athleteId === athleteId && c.day <= day),
    fitness: selectFitnessSeries(data, athleteId, day).filter((p) => p.day <= day),
    // The athlete can read a flag, and a flag names the sessions it is about.
    planned: planned.filter((w) => !w.hidden).map((w) => ({
      id: w.id,
      athleteId: w.athleteId,
      day: w.day,
      sport: w.sport,
      title: w.title,
      keySession: w.keySession,
    })),
    evaluations: ev.planned.map((e) => ({ plannedId: e.plannedId, band: e.band })),
  }
  return changeFlags(data, athleteId, (state) => stepFlags(athleteId, day, input, state))
}

/** Re-match plans and activities for one athlete so activities carry their plan link and band. */
function rematch(data: LareeData, athleteId: AthleteId, today: DayOffset): Activity[] {
  const planned = data.planned.filter((w) => w.athleteId === athleteId)
  const mine = data.activities.filter((a) => a.athleteId === athleteId)
  const ev = evaluateCompliance(planned, mine, today, data.withheld?.filter((w) => w.athleteId === athleteId))
  const withheld = new Map(ev.withheldMatches)
  const link = new Map(ev.planned.filter((e) => e.status === 'matched').map((e) => [e.activityId, e]))
  const unplanned = new Set(ev.unplannedActivityIds)
  return data.activities.map((a) => {
    if (a.athleteId !== athleteId) return a
    const l = link.get(a.id)
    const band = l ? l.band : unplanned.has(a.id) ? ('unplanned' as const) : undefined
    // The same object when nothing changed, so the sync and the screens can skip it.
    const matchedId = l?.plannedId ?? withheld.get(a.id)
    if (a.matchedWorkoutId === matchedId && a.complianceBand === band) return a
    const { matchedWorkoutId: _m, complianceBand: _c, ...base } = a
    return { ...base, ...(matchedId ? { matchedWorkoutId: matchedId } : {}), ...(band ? { complianceBand: band } : {}) }
  })
}

/** One athlete's loads with the thresholds as they are now (docs/spec/metrics.md 1.4). */
const reload = (data: LareeData, athleteId: AthleteId): Activity[] =>
  data.activities.map((a) => {
    if (a.athleteId !== athleteId) return a
    const load = currentLoad(a, thresholdsOn(athleteId, a.day, data.thresholds))
    // The same object when nothing changed, so the sync and the screens can skip it.
    if (load === a.load) return a
    const intensity = a.summary.intensity !== undefined && load.intensity !== null ? { intensity: load.intensity } : {}
    return { ...a, load, summary: { ...a.summary, ...intensity } }
  })

/** One step of a change: what it puts in place of the data so far. */
type Step = (data: LareeData) => Partial<LareeData>

/** Add rows for awards earned since the last look. Awards are never taken back. */
const awardBadges =
  (athleteId: AthleteId): Step =>
  (data) => {
    const have = new Set(data.badges.map((b) => b.id))
    const fresh = earnedAwards(data, athleteId, clockToday())
      .filter((a) => !have.has(a.id))
      .map((a): Badge => ({ id: a.id, athleteId: a.athleteId, key: a.key, earnedDay: a.earnedDay, sourceItemId: a.sourceItemId }))
    return fresh.length === 0 ? {} : { badges: [...data.badges, ...fresh] }
  }

/** After activities, thresholds, check-ins or the plan change: loads, matches, the flag rules, badges. */
const settle = (athleteId: AthleteId, evalDay: DayOffset = clockToday()): Step[] => [
  (d) => ({ activities: reload(d, athleteId) }),
  (d) => ({ activities: rematch(d, athleteId, Math.max(clockToday(), evalDay)) }),
  (d) => runFlags(d, athleteId, clockToday()),
  awardBadges(athleteId),
]

const sameValue = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b)

/** Apply a batch to a working list of workouts. Returns the new list, and what undo needs. */
function applyChanges(planned: readonly PlannedWorkout[], changes: readonly PlanChange[]) {
  let list = planned.slice()
  const before = new Map<string, PlannedWorkout>()
  const added: string[] = []
  const athletes = new Set<AthleteId>()
  for (const c of changes) {
    if (c.kind === 'add') {
      if (list.some((w) => w.id === c.workout.id)) continue
      list.push(c.workout)
      added.push(c.workout.id)
      athletes.add(c.workout.athleteId)
      continue
    }
    const w = list.find((p) => p.id === c.id)
    if (!w) continue
    // A change that leaves the session as it is (a save with no edits, a move to where it
    // already sits) is not a change: it records nothing, so it pushes no undo step.
    if (c.kind === 'update' && Object.entries(c.patch).every(([k, v]) => sameValue(w[k as keyof PlannedWorkout], v))) continue
    if (c.kind === 'move' && c.day === w.day && (c.order === undefined || c.order === w.order)) continue
    athletes.add(w.athleteId)
    if (!before.has(w.id) && !added.includes(w.id)) before.set(w.id, w)
    if (c.kind === 'delete') list = list.filter((p) => p.id !== c.id)
    else if (c.kind === 'update') list = list.map((p) => (p.id === c.id ? { ...p, ...c.patch } : p))
    else {
      const order =
        c.order ??
        list.filter((p) => p.athleteId === w.athleteId && p.day === c.day && p.id !== c.id).reduce((m, p) => Math.max(m, p.order + 1), 0)
      list = list.map((p) => (p.id === c.id ? { ...p, day: c.day, order } : p))
    }
  }
  return { list, before: [...before.values()], added, athleteIds: [...athletes] }
}

export const useLaree = create<LareeState>()(
  persist(
    (set, get) => {
      /**
       * Take these steps in order, as one update: every update saves the whole store. When a step
       * fails, the ones before it are kept: a record the rules cannot read must not cost the person
       * the one they just made.
       */
      const update = (steps: readonly Step[], rest: Partial<LareeState> = {}) => {
        let { data } = get()
        try {
          for (const step of steps) data = { ...data, ...step(data) }
        } finally {
          set({ ...rest, data })
        }
      }
      const patch = (step: Step) => update([step])
      const applyBatch = (changes: readonly PlanChange[], label: string): string[] => {
        const hide = isLive && get().data.settings['coach']?.hideNewSessions
        const r = applyChanges(
          get().data.planned,
          hide ? changes.map((c) => (c.kind === 'add' ? { ...c, workout: { ...c.workout, hidden: true } } : c)) : changes,
        )
        if (r.before.length === 0 && r.added.length === 0) return []
        update([() => ({ planned: r.list }), ...r.athleteIds.flatMap((id) => settle(id))], {
          undoStack: [...get().undoStack, { label, before: r.before, added: r.added, athleteIds: r.athleteIds }],
        })
        return r.added
      }
      return {
        data: __LIVE__ ? emptyLiveData() : freshData(),
        anchor: runtimeStartEpochDay(),
        storageFailed: false,
        aiUnsavedOwners: [],
        bannerDismissed: false,
        unreadable: isSavedDataUnreadable(),
        undoStack: [],

        logActivity: (activity) =>
          update([
            (d) => ({ activities: [...d.activities.filter((a) => a.id !== activity.id), activity] }),
            ...settle(activity.athleteId, activity.day),
          ]),
        moveWorkout: (id, day, order) => {
          const w = get().data.planned.find((p) => p.id === id)
          if (!w) return
          applyBatch([{ kind: 'move', id, day, ...(order !== undefined ? { order } : {}) }], `Moved ${w.title}`)
        },
        applyPlanChanges: (changes, label) => applyBatch(changes, label),
        deletePlanned: (id) => {
          const w = get().data.planned.find((p) => p.id === id)
          if (w) applyBatch([{ kind: 'delete', id }], `Removed ${w.title}`)
        },
        undo: () => {
          const entry = get().undoStack.at(-1)
          if (!entry) return
          const putBack: Step = (d) => {
            const gone = new Set(entry.added)
            const restored = new Map(entry.before.map((w) => [w.id, w]))
            const kept = d.planned.filter((w) => !gone.has(w.id)).map((w) => restored.get(w.id) ?? w)
            const present = new Set(kept.map((w) => w.id))
            return { planned: [...kept, ...entry.before.filter((w) => !present.has(w.id))] }
          }
          update([putBack, ...entry.athleteIds.flatMap((id) => settle(id))], { undoStack: get().undoStack.slice(0, -1) })
        },
        saveTemplate: (template) =>
          patch((d) => ({
            templates: d.templates.some((t) => t.id === template.id)
              ? d.templates.map((t) => (t.id === template.id ? template : t))
              : [...d.templates, template],
          })),
        saveCheckIn: (checkIn) =>
          update([
            (d) => ({
              // One check-in per athlete per day: saving again replaces it.
              checkIns: [
                ...d.checkIns.filter((c) => !(c.athleteId === checkIn.athleteId && c.day === checkIn.day)),
                checkIn,
              ].toSorted((a, b) => a.day - b.day),
              skippedCheckIns: d.skippedCheckIns.filter((s) => !(s.athleteId === checkIn.athleteId && s.day === checkIn.day)),
            }),
            ...settle(checkIn.athleteId),
          ]),
        skipCheckIn: (athleteId, day = clockToday()) =>
          patch((d) =>
            d.checkIns.some((c) => c.athleteId === athleteId && c.day === day) ||
            d.skippedCheckIns.some((s) => s.athleteId === athleteId && s.day === day)
              ? {}
              : { skippedCheckIns: [...d.skippedCheckIns, { athleteId, day }] },
          ),
        resettle: (athleteIds) => update(athleteIds.flatMap((id) => settle(id))),
        acknowledgeFlag: (flagId, athleteId, day = clockToday()) =>
          patch((d) => changeFlags(d, athleteId, (state) => acknowledgeFlag(state, flagId, day))),
        resolveFlag: (flagId, athleteId, note, day = clockToday()) =>
          patch((d) => changeFlags(d, athleteId, (state) => resolveFlag(state, flagId, day, note))),
        addFlagNote: (flagId, athleteId, text, day = clockToday()) =>
          patch((d) => changeFlags(d, athleteId, (state) => addFlagNote(state, flagId, day, text))),
        undoFlagAction: (athleteId, flagId, before, after, unquiet) => {
          const next = undoFlagAction(flagsOf(get().data.flagsState, athleteId), flagId, before, after, unquiet)
          if (!next) return false
          patch((d) => changeFlags(d, athleteId, () => next))
          return true
        },
        sendKudos: (input, day = clockToday()) => {
          const k: Kudos = { id: newId(), athleteId: input.athleteId, day, seenByAthlete: false }
          if (input.activityId !== undefined) k.activityId = input.activityId
          if (input.message !== undefined && input.message.trim() !== '') k.message = input.message.trim()
          update([(d) => ({ kudos: [...d.kudos, k] }), awardBadges(input.athleteId)])
        },
        markKudosSeen: (athleteId, kudosIds) =>
          patch((d) => ({
            kudos: d.kudos.map((k) =>
              k.athleteId === athleteId && !k.seenByAthlete && (!kudosIds || kudosIds.includes(k.id))
                ? { ...k, seenByAthlete: true }
                : k,
            ),
          })),
        setActivityCoachNote: (activityId, note) =>
          patch((d) => {
            const text = note.trim()
            const { [activityId]: _old, ...rest } = d.activityNotes
            return { activityNotes: text ? { ...rest, [activityId]: text } : rest }
          }),
        changeThreshold: (athleteId, kind, value, effectiveFromDay, source = 'coachEdit') =>
          update([
            (d) => ({
              // History is kept: a new row, except that the same kind on the same day is replaced.
              thresholds: [
                ...d.thresholds.filter(
                  (t) => !(t.athleteId === athleteId && t.kind === kind && t.effectiveFromDay === effectiveFromDay),
                ),
                { athleteId, kind, value, effectiveFromDay, source },
              ],
            }),
            ...settle(athleteId),
          ]),
        addRace: (race) => {
          const id = newId()
          patch((d) => ({ races: [...d.races, { ...race, id }] }))
          return id
        },
        updateRace: (id, change) => patch((d) => ({ races: d.races.map((r) => (r.id === id ? { ...r, ...change } : r)) })),
        deleteRace: (id) => patch((d) => ({ races: d.races.filter((r) => r.id !== id) })),
        setPhases: (athleteId, phases) =>
          patch((d) => ({ phases: [...d.phases.filter((p) => p.athleteId !== athleteId), ...phases] })),
        derivePhasesFromRace: (raceId, options) => {
          const race = get().data.races.find((r) => r.id === raceId)
          if (!race) return []
          const derived = derivePhases(race, options).map((p) => ({
            ...p,
            athleteId: race.athleteId,
            id: newId(),
          }))
          if (derived.length > 0) get().setPhases(race.athleteId, derived)
          return derived
        },
        markBadgesSeen: (athleteId, badgeIds) =>
          patch((d) => {
            const ids = badgeIds ?? d.badges.filter((b) => b.athleteId === athleteId).map((b) => b.id)
            const seen = new Set(d.badgeSeen[athleteId] ?? [])
            ids.forEach((id) => seen.add(id))
            return { badgeSeen: { ...d.badgeSeen, [athleteId]: [...seen] } }
          }),
        setAiConsent: (owner, on) => {
          if (!(on ? canTurnOn : canTurnOff)(owner, useViewer.getState())) return false
          patch((d) => ({ settings: { ...d.settings, [owner]: { ...settingsOf(d.settings, owner), aiConsent: on } } }))
          const saved = () => {
            // A withdrawal that did not reach the main save is written as a small note of its own,
            // which loading applies.
            const missed = isStorageFailed() && !on
            const note = noteAiWithdrawn(owner, missed)
            const prev = get().aiUnsavedOwners
            // A main save that worked holds every owner's current choice.
            const owners = isStorageFailed() ? prev.filter((o) => o !== owner) : []
            // A note kept only for this browser session still counts as unsaved: closing the browser drops it.
            if (missed && note !== 'local') owners.push(owner)
            if (owners.length !== prev.length || owners.some((o) => !prev.includes(o))) set({ aiUnsavedOwners: owners })
          }
          // The demo's save is done by now. The live one is on its way: the note stands until it lands.
          if (__LIVE__) {
            if (!on) noteAiWithdrawn(owner, true)
            void deviceCopySaved().then(saved)
          } else saved()
          return true
        },
        setSettings: (owner, change) =>
          patch((d) => ({ settings: { ...d.settings, [owner]: { ...settingsOf(d.settings, owner), ...change } } })),
        setDraft: (key, value) => patch((d) => ({ drafts: { ...d.drafts, [key]: value } })),
        clearDraft: (key) =>
          patch((d) => {
            const { [key]: _gone, ...rest } = d.drafts
            return { drafts: rest }
          }),
        setPref: (key, value) => patch((d) => ({ prefs: { ...d.prefs, [key]: value } })),
        dismissStorageBanner: () => set({ bannerDismissed: true }),
        reset: () => {
          // The live app has no seed to go back to (and so does not carry the seed generator).
          set({ data: __LIVE__ ? emptyLiveData() : freshData(), anchor: runtimeStartEpochDay(), undoStack: [], unreadable: false, aiUnsavedOwners: [] })
          // Reset clears every consent choice, the withdrawal note included (docs/spec/ai.md 4).
          // Only once the fresh data is saved: if that save failed, a reload brings the old copy
          // back, and the note must still be there to keep AI off.
          if (!isStorageFailed()) clearAiWithdrawn()
          // IA 7.8: after a reset the switcher returns to the role picker state.
          useViewer.setState({ role: 'athlete', athleteId: 'amir', coachAthleteId: 'amir', chosen: false })
        },
      }
    },
    {
      name: isLive ? LIVE_STORE_KEY : STORE_KEY,
      version: STORE_VERSION,
      storage: __LIVE__ ? createDeviceStorage<Persisted>() : createLareeStorage<Persisted>(),
      partialize: (s) => ({ data: s.data, anchor: s.anchor }),
      migrate: (persisted, version): Persisted => {
        const m = migrate(persisted, version)
        // v4 changed who the demo athletes are: merge drops a copy from another week. Real accounts keep theirs.
        if (m && !__LIVE__ && version < 4) m['anchor'] = -1
        // Unusable input becomes an unusable payload, which merge reports as unreadable.
        return (m ?? { data: null, anchor: -1 }) as unknown as Persisted
      },
      merge: (persisted, current) => {
        const p = persisted as Partial<Persisted> | null | undefined
        if (!p) return current
        if (!isUsable(p.data)) return { ...current, unreadable: true }
        // Day offsets count from the Monday 16 weeks before this week. A saved copy from an
        // earlier week would sit on the wrong dates, so a new week starts from a fresh seed.
        if (p.anchor !== current.anchor) return current
        const { data, withdrawn } = withAiWithdrawals({ ...current.data, ...p.data })
        // A withdrawal the main save missed and only the session note holds is still unsaved after a
        // reload (docs/spec/ai.md 4.1). A local note lasts, so it counts as saved.
        const sessionOnly = readAiWithdrawnSessionOnly()
        const unsaved = withdrawn.filter((o) => sessionOnly.includes(o))
        return { ...current, data, aiUnsavedOwners: [...new Set([...current.aiUnsavedOwners, ...unsaved])] }
      },
    },
  ),
)

// Mirror the storage status into the store so screens can read it as a flag.
onStorageStatus((failed) => {
  if (useLaree.getState().storageFailed !== failed) useLaree.setState({ storageFailed: failed })
})
