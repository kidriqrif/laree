import { Fragment, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Button as AriaButton } from 'react-aria-components/Button'
import { Link, useBlocker } from 'react-router'
import { ATHLETES, inGroups, tabColour } from '../../../app/people.ts'
import { fmtDay, fmtDuration } from '../../../charts/index.ts'
import type { PlannedItem, selectWeek } from '../../../data/selectors.ts'
import { useLaree } from '../../../data/store.ts'
import { WEEKDAYS, weekdayIndex } from '../../../domain/time.ts'
import type { AthleteId, DayOffset, PlannedWorkout } from '../../../domain/types.ts'
import { Button, Fold, SportMark } from '../../../ui/core/index.ts'
import { TextField } from '../../../ui/form/index.ts'
import { showToast, showUndoToast } from '../../../ui/overlay/index.ts'
import { AlsoFor, namesOf } from './AlsoFor.tsx'
import { sessionName } from '../../shared/activity/format.ts'
import styles from './NotebookWeek.module.css'
import { addInOrder, canHide, halfOfDay, sessionFromShorthand, undoIfLatest, undoStepOf } from './sessionModel.ts'
import type { Half } from './sessionModel.ts'
import { parseShorthand } from './shorthand.ts'

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0)

/** Only the newest Undo works, and a stack of messages would cover the boxes: each one replaces the last. */
let dismissAdded: () => void = () => {}

/**
 * Leave the box being written in, so it saves. The router asks this before every change of page, Back
 * included, and it never blocks one. An iPhone keeps the keyboard in the box when a tab is tapped.
 */
const saveOpenBox = (): boolean => {
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
  return false
}

/** One tab per athlete, like the sticky notes on a coach's notebook. */
export function AthleteTabs({ value, search }: { value: AthleteId; search: string }) {
  const tabs = useRef<HTMLElement>(null)
  useEffect(() => {
    tabs.current?.querySelector(`[href*="/${value}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [value])
  if (ATHLETES.length < 2) return null
  return (
    <nav ref={tabs} className={styles.tabs} style={{ '--tab': tabColour(value) } as CSSProperties} aria-label="Athletes">
      {inGroups(ATHLETES).map((g) => (
        <Fragment key={g.name ?? ''}>
          {g.name ? <span className={styles.groupName}>{g.name}</span> : null}
          {g.people.map((a) => (
            <Link
              key={a.id}
              to={{ pathname: `/coach/calendar/${a.id}`, search }}
              className={styles.tab}
              style={{ '--tab': tabColour(a.id) } as CSSProperties}
              aria-current={a.id === value ? 'page' : undefined}
            >
              {a.name}
            </Link>
          ))}
        </Fragment>
      ))}
    </nav>
  )
}

function show(w: PlannedWorkout) {
  const step = undoStepOf(() =>
    useLaree.getState().applyPlanChanges([{ kind: 'update', id: w.id, patch: { hidden: undefined } }], `Showed ${w.title}`),
  )
  const name = ATHLETES.find((a) => a.id === w.athleteId)?.name ?? 'the athlete'
  dismissAdded()
  if (step) dismissAdded = showUndoToast(`${name} can now see ${w.title}.`, () => undoIfLatest(step))
}

// The session just written, until its row has shown it.
let written: string | undefined

function Session({ item, onOpen }: { item: PlannedItem; onOpen: (id: string) => void }) {
  const { workout: w, activity } = item
  const hidden = w.hidden === true && canHide(w.athleteId)
  const [fresh] = useState(() => w.id === written)
  useEffect(() => {
    if (fresh) written = undefined
  }, [fresh])
  return (
    <li data-fresh={fresh || undefined}>
      <AriaButton className={styles.session} onPress={() => {
          dismissAdded()
          onOpen(w.id)
        }}
      >
        {w.sport === 'other' ? null : <SportMark sport={w.sport} size={18} />}
        <span className={styles.sessionText}>
          <span className={styles.sessionTitle}>{sessionName(w.title, w.sport)}</span>
          <span className={styles.meta} data-numeric>
            {w.plannedDistanceM ? `${Math.round(w.plannedDistanceM / 10) / 100} km, ` : ''}
            {fmtDuration(w.plannedDurationS)}
            {w.keySession ? ', key' : ''}
            {hidden ? ', hidden' : ''}
            {activity ? ', done' : ''}
          </span>
          {w.coachNote ? <span className={`${styles.meta} ${styles.note}`}>{w.coachNote}</span> : null}
        </span>
      </AriaButton>
      {hidden ? (
        <Button variant="secondary" aria-label={`Show ${w.title} to the athlete`} onPress={() => show(w)}>
          Show
        </Button>
      ) : null}
    </li>
  )
}

/** Where the coach writes. It saves on Enter, or when they tap the next box. */
function WriteBox({ athleteId, also, day, half }: { athleteId: AthleteId; also: readonly AthleteId[]; day: DayOffset; half: Half }) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string>()
  const unsaved = useRef('')
  const change = (next: string) => {
    unsaved.current = next
    setText(next)
  }
  useEffect(
    () => () => {
      const left = unsaved.current.trim()
      if (left !== '') showToast(`Not added: ${left}`)
    },
    [],
  )
  const write = () => {
    if (text.trim() === '') {
      setError(undefined)
      return
    }
    const typed = parseShorthand(text)
    if ('error' in typed) {
      setError(typed.error)
      return
    }
    const { data, applyPlanChanges } = useLaree.getState()
    const w = sessionFromShorthand(typed, data.planned, data.thresholds, athleteId, day, half)
    // Each athlete's own pace sets the time for a distance.
    const all = [w, ...also.map((id) => sessionFromShorthand(typed, data.planned, data.thresholds, id, day, half))]
    written = w.id
    const step = undoStepOf(() => applyPlanChanges(all.flatMap((x) => addInOrder(x, data.planned)), `Added ${w.title}`))
    dismissAdded()
    if (step) dismissAdded = showUndoToast(`Added ${w.title}, ${fmtDuration(w.plannedDurationS)}${also.length > 0 ? `, for ${namesOf([athleteId, ...also])}` : ''}.`, () => undoIfLatest(step))
    change('')
    setError(undefined)
  }
  return (
    <TextField
      label={`Add to ${WEEKDAYS[weekdayIndex(day)]} ${half}`}
      value={text}
      onChange={change}
      onBlur={write}
      onKeyDown={(e) => {
        // Enter also accepts a word an input method is still composing. Safari marks that one only with 229.
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) write()
      }}
      error={error}
      placeholder="Add"
      autoComplete="off"
      enterKeyHint="done"
    />
  )
}

/** The Calendar on a phone: one athlete's week as a notebook page, with AM and PM boxes to write in. */
export function NotebookWeek({
  athleteId,
  summary,
  today,
  onOpen,
  also,
  onAlso,
}: {
  athleteId: AthleteId
  /** Who else gets what is written here. */
  also: readonly AthleteId[]
  onAlso: (ids: AthleteId[]) => void
  summary: ReturnType<typeof selectWeek>
  today: DayOffset
  onOpen: (id: string) => void
}) {
  useBlocker(saveOpenBox)
  return (
    <div className={styles.week}>
      <p className={styles.total} data-numeric>
        <strong>{fmtDuration(summary.plannedDurationS)}</strong> planned
        {summary.target ? `, target ${fmtDuration(summary.target.hoursTarget * 3600)}` : ''}
      </p>
      <AlsoFor label="Also write for" athleteId={athleteId} value={also} onChange={onAlso} />
      <div className={styles.columns} aria-hidden="true">
        <span />
        <span>AM</span>
        <span>PM</span>
      </div>
      <ol className={styles.days} aria-label="Sessions by day">
        {summary.days.map((d) => {
          const weekday = WEEKDAYS[weekdayIndex(d.day)] ?? ''
          const date = fmtDay(d.day)
          const anyTime = d.planned.filter((p) => halfOfDay(p.workout) === null)
          return (
            <li key={d.day} className={styles.day} data-today={d.day === today || undefined}>
              <div className={styles.dayHead}>
                <h2 className={styles.dayName}>
                  <span className="sr-only">
                    {weekday} {date}
                  </span>
                  <span aria-hidden="true">{weekday.slice(0, 3)}</span>
                  <span aria-hidden="true">{date.split(' ')[0]}</span>
                </h2>
                <span className={styles.dayTotal} data-numeric>
                  {d.planned.length > 0 ? fmtDuration(sum(d.planned.map((p) => p.workout.plannedDurationS))) : 'Rest'}
                </span>
              </div>
              {anyTime.length > 0 ? (
                <ul className={`${styles.sessions} ${styles.anyTime}`} aria-label="Any time">
                  {anyTime.map((p) => (
                    <Session key={p.workout.id} item={p} onOpen={onOpen} />
                  ))}
                </ul>
              ) : null}
              {(['AM', 'PM'] as const).map((half) => {
                const items = d.planned.filter((p) => halfOfDay(p.workout) === half)
                if (d.day < today && items.length === 0) return <div key={half} className={styles.half} />
                return (
                  <div key={half} className={styles.half}>
                    <h3 className="sr-only">{half}</h3>
                    <ul className={styles.sessions}>
                      {items.map((p) => (
                        <Session key={p.workout.id} item={p} onOpen={onOpen} />
                      ))}
                    </ul>
                    {d.day < today ? null : <WriteBox athleteId={athleteId} also={also} day={d.day} half={half} />}
                  </div>
                )
              })}
            </li>
          )
        })}
      </ol>
      <Fold bare id="how" title="How to write a session">
        <p className={styles.meta}>Write a session in a box, such as run 1.30 (1 h 30 min) or easy 6km. Put sets after a comma: run 1.10, 15 x 1min. Tap a session to change or move it.</p>
      </Fold>
    </div>
  )
}
