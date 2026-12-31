import { useState } from 'react'
import { Link } from 'react-router'
import { fmtDay, fmtDuration } from '../../../charts/index.ts'
import { useLaree } from '../../../data/store.ts'
import { Button } from '../../../ui/core/index.ts'
import { DurationField, Select, Switch, TextField } from '../../../ui/form/index.ts'
import { ConfirmDialog, Drawer, showUndoToast } from '../../../ui/overlay/index.ts'
import type { Sport } from '../../../domain/types.ts'
import { SPORT_OPTIONS } from '../../shared/activity/format.ts'
import styles from './CalendarPage.module.css'
import { buildPatch, canHide, halvesInOrder, isDirty, undoIfLatest, undoStepOf, valuesOf, validate } from './sessionModel.ts'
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
  const [tried, setTried] = useState(false)
  const [asking, setAsking] = useState(false)

  if (!workout) return null
  const original = valuesOf(workout)
  const values = { ...original, ...changed }
  const dirty = isDirty(original, values)
  const errors = validate(values)
  const set = (patch: Partial<EditorValues>) => setChanged((c) => ({ ...c, ...patch }))

  const requestClose = () => {
    if (dirty) setAsking(true)
    else onClose()
  }

  const save = () => {
    setTried(true)
    if (errors.title || errors.duration) return
    const title = values.title.trim()
    const patch = buildPatch(workout, values)
    const sameDay = useLaree
      .getState()
      .data.planned.filter((p) => p.athleteId === workout.athleteId && p.day === workout.day)
      .map((p) => (p.id === workout.id ? { ...p, ...patch } : p))
    const order = values.half === original.half ? [] : halvesInOrder(sameDay)
    const step = undoStepOf(() =>
      useLaree.getState().applyPlanChanges([{ kind: 'update', id: workout.id, patch }, ...order], `Edited ${title}`),
    )
    if (step) showUndoToast(`Saved ${title}.`, () => undoIfLatest(step))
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
            <Button variant="primary" onPress={save}>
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
          <Select
            label="Time of day"
            options={HALVES}
            value={values.half}
            onChange={(id) => set({ half: id as EditorValues['half'] })}
          />
          <DurationField
            label="Duration"
            hint="For example 45:00 or 1:15:00"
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
          <p className={styles.formMeta}>
            Load {Math.round(workout.plannedLoad)}, on {fmtDay(workout.day)}.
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
