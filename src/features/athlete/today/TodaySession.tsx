import { useId, useState } from 'react'
import { Link } from 'react-router'
import { fmtDistance, fmtNumber } from '../../../charts/index.ts'
import type { PlannedItem } from '../../../data/selectors.ts'
import type { LoadThresholds } from '../../../domain/metrics/load.ts'
import type { Activity, Race, Sport, Step, WithheldSession } from '../../../domain/types.ts'
import { PlainButton, SportMark, StatusChip, buttonClass } from '../../../ui/core/index.ts'
import { SportGlyph } from '../../../ui/core/glyphs.tsx'
import { IconChevronRight } from '../../../ui/icons/icons-core.tsx'
import { BAND_LABELS, fmtClock, statusOf } from '../../shared/activity/format.ts'
import { segmentsOf } from '../workout/targets.ts'
import { durationWords, stepLines, sessionName, sportKey, sportName } from './todayModel.ts'
import { sportHeading } from '../../shared/activity/format.ts'
import styles from './TodayPage.module.css'

/**
 * The session's own shape in the block: wide is long, tall and bright is hard. The steps say the same in words.
 */
function Shape({ steps, sport, th }: { steps: readonly Step[]; sport: Sport; th: LoadThresholds }) {
  const parts = segmentsOf(steps, sport, th)
  const last = parts.at(-1)
  if (!last) return null
  const total = last.startS + last.durS
  // From 30% of threshold up, so an easy part stays low beside a hard one.
  const top = Math.max(100, ...parts.map((p) => Math.max(p.from, p.to))) - 30
  const y = (v: number) => 100 - (Math.max(8, v - 30) / top) * 100
  return (
    <svg className={styles.shape} viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
      {parts.map((p) => {
        const x = (p.startS / total) * 1000
        const end = ((p.startS + p.durS) / total) * 1000
        return <path key={p.startS} d={`M${x} 100V${y(p.from)}L${end} ${y(p.to)}V100z`} data-zone={p.zone} />
      })}
    </svg>
  )
}

function joinSentences(parts: ReadonlyArray<string | null | false | undefined>): string {
  return parts.filter((p): p is string => typeof p === 'string' && p !== '').map((p) => `${p}.`).join(' ')
}

export interface TodaySessionProps {
  item: PlannedItem
  th: LoadThresholds
  /** The screen's one primary action: the first session still to log. */
  primary: boolean
  onLog: (workoutId: string) => void
}

/**
 * Today's session: a block in the sport's colour that links to the workout, then the steps, the coach's
 * note and "Log it" (or the result and "See activity", once done).
 */
export function TodaySession({ item, th, primary, onLog }: TodaySessionProps) {
  const { workout: w, evaluation, activity } = item
  const done: Activity | undefined = evaluation?.status === 'matched' ? activity : undefined
  const band = done ? evaluation?.band : undefined
  const noteId = useId()
  const title = sessionName(w.title, w.sport)

  // The result stamps in only when it changes while the screen is open, as after a save.
  const isDone = done !== undefined
  const [wasDone, setWasDone] = useState(isDone)
  const [stamp, setStamp] = useState(false)
  if (wasDone !== isDone) {
    setWasDone(isDone)
    setStamp(isDone)
  }

  const planned = durationWords(w.plannedDurationS)
  const actual = done ? durationWords(done.summary.durationS) : null
  const steps = done ? [] : stepLines(w.steps, th)
  const name = joinSentences([
    sportHeading(w.sport),
    title,
    actual ? `Done in ${actual}` : planned,
    w.keySession && 'Key session',
    band && BAND_LABELS[band],
  ])
  const distanceM = done ? done.summary.distanceM : w.plannedDistanceM
  const glyph = sportKey(w.sport)

  return (
    <div className={styles.session} data-state={done ? 'done' : 'open'}>
      <Link
        to={`/athlete/workout/${w.id}`}
        viewTransition
        // The tapped block grows into the workout's heading. Named on tap: a name must be the only one on the page.
        onClick={(e) => e.currentTarget.style.setProperty('view-transition-name', 'session')}
        className={styles.block}
        data-sport={w.sport}
        aria-label={name}
        aria-describedby={w.coachNote ? noteId : undefined}
        data-testid="today-session"
      >
        <span className={styles.sport}>
          {glyph ? <SportGlyph sport={glyph} size={28} /> : null}
          {sportHeading(w.sport)}
          {w.keySession ? <span className={styles.key}>Key session</span> : null}
        </span>
        <span className={styles.sessionTitle}>{title}</span>
        <span className={styles.facts}>
          <span>{(actual ?? planned)}</span>
          {distanceM === undefined ? null : <span>{fmtDistance(distanceM, w.sport)}</span>}
          {w.startMinute === undefined ? null : <span>{fmtClock(w.startMinute)}</span>}
        </span>
        <Shape steps={w.steps} sport={w.sport} th={th} />
      </Link>
      {done && band ? (
        <p className={styles.result} data-stamp={stamp || undefined}>
          <StatusChip status={statusOf(band)} label={BAND_LABELS[band]} />
          <span className={styles.rowMeta}>
            Planned {planned}, load {fmtNumber(done.load.load)}
          </span>
        </p>
      ) : null}
      {steps.length > 0 ? (
        <ol className={styles.steps} aria-label="Steps">
          {steps.map((x) => (
            <li key={x.id}>
              <span>{x.what}</span>
              {/* A number stays on the line with its unit. */}
              <span>{x.amount.replace(/(\d) (?=[a-z/])/g, '$1\u00a0')}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {w.coachNote ? (
        <p className={styles.note} id={noteId}>
          <strong>Coach:</strong> {w.coachNote}
        </p>
      ) : null}
      <div className={styles.sessionActions}>
        {done ? (
          <Link
            to={`/athlete/activity/${done.id}`}
            className={buttonClass('secondary', styles.wide)}
            aria-label={`See activity: ${title}`}
          >
            See activity
          </Link>
        ) : (
          <PlainButton
            variant={primary ? 'primary' : 'secondary'}
            className={styles.wide}
            aria-label={`Log it: ${title}`}
            onPress={() => onLog(w.id)}
          >
            Log it
          </PlainButton>
        )}
      </div>
    </div>
  )
}

/** The last week before a race: the days left, as large as they will go. */
export function RaceBlock({ race, days }: { race: Race; days: number }) {
  return (
    <section aria-label="Next race" className={styles.block} data-sport="race" data-testid="race-block">
      {days === 0 ? (
        <span className={styles.countdown}>Race day</span>
      ) : (
        <span className={styles.countdown}>
          {days} <span>{days === 1 ? 'day' : 'days'}</span>
        </span>
      )}
      <span className={styles.facts}>{days === 0 ? race.name : `to ${race.name}`}</span>
    </section>
  )
}

/** A planned rest day: one large, quiet block with nothing to do in it. */
export function RestDay() {
  return (
    <section aria-label="Rest day" className={styles.block} data-sport="rest" data-testid="rest-day">
      <span className={styles.sessionTitle}>Rest day</span>
      <span>Rest days count towards your streak.</span>
    </section>
  )
}

/** Logged today and not matched to a plan. */
export function UnplannedResult({ activity: a }: { activity: Activity }) {
  const f = durationWords(a.summary.durationS)
  return (
    <Link to={`/athlete/activity/${a.id}`} className={styles.row} data-testid="unplanned-result">
      <StatusChip status="unplanned" />
      <span className={styles.rowMain}>
        <span className={styles.rowTitle}>{sessionName(a.title, a.sport)}</span>
        <span className={styles.rowMeta}>
          {sportName(a.sport)}, {f}, load {fmtNumber(a.load.load)}
        </span>
      </span>
      <IconChevronRight size={20} className={styles.chev} />
    </Link>
  )
}

/** Yesterday's session that ended unlogged. It can still be logged from the sheet. */
export function MissedRow({ item, onLog }: { item: PlannedItem; onLog: (workoutId: string) => void }) {
  const w = item.workout
  return (
    <div className={styles.row} data-testid="missed-row">
      <StatusChip status="missed" />
      <span className={styles.rowMain}>
        <span className={styles.rowTitle}>Yesterday: {sessionName(w.title, w.sport)}</span>
        <span className={styles.rowMeta}>
          {sportName(w.sport)}, {durationWords(w.plannedDurationS)}. Did it after all? Log it and it counts.
        </span>
      </span>
      <PlainButton variant="quiet" aria-label={`Log it: yesterday's ${sessionName(w.title, w.sport)}`} onPress={() => onLog(w.id)}>
        Log it
      </PlainButton>
    </div>
  )
}

/** Tomorrow, small: enough to plan the evening. */
export function TomorrowRows({ items, planned }: { items: readonly PlannedItem[]; planned: boolean }) {
  if (items.length === 0) {
    return (
      <li className={styles.row}>
        <span className={styles.rowLabel}>Tomorrow</span>
        <span className={styles.rowMain}>
          <span className={styles.rowTitle}>{planned ? 'Rest day' : 'Nothing planned yet'}</span>
        </span>
      </li>
    )
  }
  return (
    <>
      {items.map(({ workout: w }) => {
        const key = sportKey(w.sport)
        const f = durationWords(w.plannedDurationS)
        return (
          <li key={w.id}>
            <Link to={`/athlete/workout/${w.id}`} className={styles.row}>
              <span className={styles.rowLabel}>Tomorrow</span>
              {key ? <SportMark sport={key} /> : null}
              <span className={styles.rowMain}>
                <span className={styles.rowTitle}>{sessionName(w.title, w.sport)}</span>
                <span className={styles.rowMeta}>
                  <span className={styles.sportWord}>{sportName(w.sport)}, </span>
                  {f}
                  {w.keySession ? <span className={styles.sportWord}>, Key session</span> : null}
                </span>
              </span>
              <IconChevronRight size={20} className={styles.chev} />
            </Link>
          </li>
        )
      })}
    </>
  )
}

/** Sessions the coach has not shown yet: enough to bring the right kit, and nothing about the workout. */
export function WithheldRows({ items, label }: { items: readonly WithheldSession[]; label: string }) {
  return items.map((w) => {
    const key = sportKey(w.sport)
    return (
      <li key={w.id} className={styles.row}>
        <span className={styles.rowLabel}>{label}</span>
        {key ? <SportMark sport={key} /> : null}
        <span className={styles.rowMain}>
          <span className={styles.rowTitle}>
            {sportName(w.sport)}
            {w.startMinute === undefined ? '' : w.startMinute < 720 ? ', AM' : ', PM'}
          </span>
          <span className={styles.rowMeta}>Coach will show you this session.</span>
        </span>
      </li>
    )
  })
}
