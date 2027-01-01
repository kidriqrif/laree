import { useState } from 'react'
import { Link } from 'react-router'
import { fmtDay, fmtDuration } from '../../../charts/index.ts'
import { currentDay } from '../../../data/selectors.ts'
import { thresholdsOn } from '../../../data/seed/people.ts'
import { useLaree } from '../../../data/store.ts'
import { type CrossSport, swapRun } from '../../../domain/swap.ts'
import { WEEKDAYS, weekOfDay, weekRange, weekdayIndex } from '../../../domain/time.ts'
import type { PlanChange } from '../../../data/store.ts'
import { Button } from '../../../ui/core/index.ts'
import { DurationField, Select, Switch, TextField } from '../../../ui/form/index.ts'
import { ConfirmDialog, Drawer, showUndoToast } from '../../../ui/overlay/index.ts'
import type { AthleteId, Sport } from '../../../domain/types.ts'
import { SPORT_OPTIONS } from '../../shared/activity/format.ts'
import { AlsoFor, namesOf } from './AlsoFor.tsx'
import styles from './CalendarPage.module.css'
import { buildPatch, canHide, copiesFor, halvesInOrder, isDirty, nextOrder, undoIfLatest, undoStepOf, valuesOf, validate } from './sessionModel.ts'
import type { EditorValues } from './sessionModel.ts'

export interface SessionEditorProps {
  workoutId: string
  onClose: () => void
}

const HALVES = [
  { id: 'any', label: 'Any time' },
  { id: 'AM', label: 'AM' },
  { id: 'PM', label: 'PM' },
]

/** The session editor drawer (C4). Loaded on demand. */
export default function SessionEditor({ workoutId, onClose }: SessionEditorProps) {
  const workout = useLaree((s) => s.data.planned.find((p) => p.id === workoutId))
  const activity = useLaree((s) => s.data.activities.find((a) => a.matchedWorkoutId === workoutId))
  // Only what the coach changed, so saving keeps an edit that arrives from another device meanwhile.
  const [changed, setChanged] = useState<Partial<EditorValues>>({})
  const [also, setAlso] = useState<AthleteId[]>([])
  const [tried, setTried] = useState(false)
  const [asking, setAsking] = useState(false)

  if (!workout) return null
  const original = valuesOf(workout)
  const values = { ...original, ...changed }
  // Past days take no new sessions, even for someone ticked while another day was chosen.
  const takesCopies = values.day >= currentDay()
  const recipients = takesCopies ? also : []
  const dirty = isDirty(original, values) || recipients.length > 0
  const errors = validate(values)
  const set = (patch: Partial<EditorValues>) => setChanged((c) => ({ ...c, ...patch }))

  // The same days the week board takes: this week's, from today on.
  const { firstDay } = weekRange(weekOfDay(workout.day))
  const days = Array.from({ length: 7 }, (_, i) => firstDay + i).filter((d) => d >= currentDay() || d === workout.day)

  const requestClose = () => {
    if (dirty) setAsking(true)
    else onClose()
  }

  const save = (swapTo?: CrossSport) => {
    setTried(true)
    if (errors.title || errors.duration) return
    const patch = buildPatch(workout, values)
    if (swapTo) {
      const th = thresholdsOn(workout.athleteId, values.day, useLaree.getState().data.thresholds)
      Object.assign(patch, swapRun({ ...workout, ...patch }, swapTo, th))
    }
    const title = patch.title ?? workout.title
    const { planned } = useLaree.getState().data
    const { day } = values
    const moves = day !== workout.day
    const order = moves ? nextOrder(planned, workout.athleteId, day) : workout.order
    const others = planned.filter((p) => p.athleteId === workout.athleteId && p.day === day && p.id !== workout.id)
    const saved = { ...workout, ...patch, day, order }
    const changes: PlanChange[] = [{ kind: 'update', id: workout.id, patch }]
    if (moves) changes.push({ kind: 'move', id: workout.id, day, order })
    if (moves || values.half !== original.half) changes.push(...halvesInOrder([...others, saved]))
    changes.push(...copiesFor(saved, recipients, planned))
    const step = undoStepOf(() => useLaree.getState().applyPlanChanges(changes, `Edited ${title}`))
    if (step) showUndoToast(recipients.length > 0 ? `Saved ${title}, with a copy for ${namesOf(recipients)}.` : `Saved ${title}.`, () => undoIfLatest(step))
    onClose()
  }

  const remove = () => {
    const step = undoStepOf(() => useLaree.getState().deletePlanned(workout.id))
    if (step) showUndoToast(`Removed ${workout.title}.`, () => undoIfLatest(step))
    onClose()
  }

  return (
    <>
      <Drawer
        isOpen
        onOpenChange={(open) => {
          if (!open) requestClose()
        }}
        title={workout.title}
        data-testid="session-editor"
        footer={
          <>
            <Button variant="quiet" onPress={remove}>
              Delete session
            </Button>
            <Button variant="quiet" onPress={requestClose}>
              Cancel
            </Button>
            <Button variant="primary" onPress={() => save()}>
              Save session
            </Button>
          </>
        }
      >
        <div className={styles.form}>
          <TextField
            label="Title"
            value={values.title}
            onChange={(title) => set({ title })}
            error={tried ? errors.title : undefined}
          />
          <Select
            label="Sport"
            options={SPORT_OPTIONS}
            value={values.sport}
            onChange={(id) => set({ sport: id as Sport })}
          />
          {values.sport === 'run' && !activity ? (
            <div className={styles.swap}>
              <span>Same time and effort, no running:</span>
              <Button onPress={() => save('bike')}>Swap for a ride</Button>
              <Button onPress={() => save('swim')}>Swap for a swim</Button>
            </div>
          ) : null}
          <Select
            label="Day"
            options={days.map((d) => ({ id: String(d), label: `${WEEKDAYS[weekdayIndex(d)]} ${fmtDay(d)}` }))}
            value={String(values.day)}
            onChange={(id) => set({ day: Number(id) })}
          />
          <Select
            label="Time of day"
            options={HALVES}
            value={values.half}
            onChange={(id) => set({ half: id as EditorValues['half'] })}
          />
          <DurationField
            label="Duration"
            hint="For example 45 for 45 min, or 1.30 for 1 h 30 min."
            dotIsHours
            value={values.durationS}
            onChange={(seconds) => set({ durationS: seconds ?? 0 })}
            error={tried ? errors.duration : undefined}
          />
          <TextField
            label="Steps summary"
            hint="Changing this replaces the steps with one steady step. Use the Library to build detailed steps."
            value={values.stepsSummary}
            onChange={(stepsSummary) => set({ stepsSummary })}
          />
          <TextField
            label="Coach's note"
            hint="The athlete sees this."
            value={values.note}
            onChange={(note) => set({ note })}
          />
          <Switch label="Key session" isSelected={values.keySession} onChange={(keySession) => set({ keySession })} />
          {canHide(workout.athleteId) ? (
            <Switch label="Hidden from the athlete" isSelected={values.hidden} onChange={(hidden) => set({ hidden })} />
          ) : null}
          {takesCopies ? (
            <AlsoFor label="Give a copy to" athleteId={workout.athleteId} value={also} onChange={setAlso} />
          ) : null}
          <p className={styles.formMeta}>
            Load {Math.round(workout.plannedLoad)}.
          </p>
        </div>
        {activity ? (
          <p className={styles.formMeta}>
            Done: {activity.title}, {fmtDuration(activity.summary.durationS)}.{' '}
            <Link to={`/coach/activity/${activity.id}`}>Open the activity</Link>
          </p>
        ) : null}
      </Drawer>
      <ConfirmDialog
        isOpen={asking}
        onOpenChange={setAsking}
        thing="changes"
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        description="You have unsaved changes to this session."
        onConfirm={onClose}
      />
    </>
  )
}
