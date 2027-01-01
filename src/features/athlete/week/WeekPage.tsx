import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useViewer } from '../../../app/viewer.ts'
import { WeekBars, fmtDay, fmtMinutesWords } from '../../../charts/index.ts'
import { currentDay, selectRaces, selectWeek } from '../../../data/selectors.ts'
import type { AthleteDay, PlannedItem } from '../../../data/selectors.ts'
import { useLaree } from '../../../data/store.ts'
import { lap } from '../../../domain/gamification.ts'
import type { GamificationInput } from '../../../domain/gamification.ts'
import { BAND_LABELS, band as bandOf, displayPct, roundHalfAway } from '../../../domain/metrics/compliance.ts'
import {
  PLAN_WEEKS_AHEAD,
  WEEKDAYS,
  clampWeekOffset,
  currentWeek,
  parseWeekOffset,
  relativeWeekLabel,
  weekRange,
  weekdayIndex,
} from '../../../domain/time.ts'
import type { Activity, Sport, WithheldSession } from '../../../domain/types.ts'
import { ErrorBoundary } from '../../../ui/core/ErrorBoundary.tsx'
import { Button, Chip, EmptyState, Fold, IconButton, SportMark, StatusChip } from '../../../ui/core/index.ts'
import type { SportKey } from '../../../ui/core/index.ts'
import { IconChevronLeft, IconChevronRight } from '../../../ui/icons/index.ts'
import { SPORT_OPTIONS, sessionName, sportName, statusOf } from '../../shared/activity/format.ts'
import { WeeklyRecapPanel } from '../../shared/ai-panels/index.ts'
import { usePhone } from '../../../app/useMedia.ts'
import styles from './WeekPage.module.css'

const SWIPE_PX = 60

function SportTag({ sport }: { sport: Sport }) {
  const key: SportKey | null = sport === 'other' ? null : sport
  return key ? <SportMark sport={key} size={24} /> : <span>Other</span>
}

function PlannedRow({ item }: { item: PlannedItem }) {
  const { workout, evaluation, activity } = item
  const to = activity && evaluation?.status === 'matched' ? `/athlete/activity/${activity.id}` : `/athlete/workout/${workout.id}`
  const band = evaluation?.band
  // Written out: a helper shared with the coach's calendar would add a file to what Today loads.
  const half = workout.startMinute === undefined ? '' : workout.startMinute < 720 ? 'AM, ' : 'PM, '
  return (
    <li>
      <Link
        to={to}
        viewTransition
        onClick={(e) => e.currentTarget.style.setProperty('view-transition-name', 'session')}
        className={styles.item}
      >
        <SportTag sport={workout.sport} />
        <span className={styles.itemTitle}>{sessionName(workout.title, workout.sport)}</span>
        <span className={styles.itemMeta}>
          {half}
          {fmtMinutesWords(workout.plannedDurationS / 60)}
        </span>
        {band ? <StatusChip status={statusOf(band)} label={BAND_LABELS[band]} /> : null}
      </Link>
    </li>
  )
}

/** A session the coach has not shown yet. There is nothing to open. */
function WithheldRow({ session: w }: { session: WithheldSession }) {
  return (
    <li className={styles.item}>
      <SportTag sport={w.sport} />
      <span className={styles.itemTitle}>Coach will show you this session</span>
      {w.startMinute === undefined ? null : <span className={styles.itemMeta}>{w.startMinute < 720 ? 'AM' : 'PM'}</span>}
    </li>
  )
}

function UnplannedRow({ activity }: { activity: Activity }) {
  return (
    <li>
      <Link to={`/athlete/activity/${activity.id}`} className={styles.item}>
        <SportTag sport={activity.sport} />
        <span className={styles.itemTitle}>{sessionName(activity.title, activity.sport)}</span>
        <span className={styles.itemMeta}>{fmtMinutesWords(activity.summary.durationS / 60)}</span>
        <StatusChip status="unplanned" />
      </Link>
    </li>
  )
}

function DayRow({ day, today, raceNames, notPlanned }: { day: AthleteDay; today: number; raceNames: string[]; notPlanned: boolean }) {
  const phone = usePhone()
  const empty = day.planned.length === 0 && day.withheld.length === 0 && day.unplanned.length === 0
  return (
    <li className={styles.day} data-today={day.day === today}>
      <h2 className={styles.dayHead}>
        <span>{phone ? WEEKDAYS[weekdayIndex(day.day)]?.slice(0, 3) : WEEKDAYS[weekdayIndex(day.day)]}</span>
        <span className={styles.dayMeta}>{fmtDay(day.day)}</span>
        <span className={styles.marks}>
          {day.day === today ? <strong className={styles.now}>Today</strong> : null}
          {raceNames.map((n) => (
            <Chip key={n}>Race day: {n}</Chip>
          ))}
          {day.checkIn && !phone ? <span className={styles.dayMeta}>Checked in</span> : null}
        </span>
      </h2>
      {empty ? (
        // An empty day in a week Coach has not planned yet is not a rest day.
        <p className={styles.rest}>{notPlanned ? 'Not planned yet' : 'Rest'}</p>
      ) : (
        <ul className={styles.items}>
          {day.planned.map((p) => (
            <PlannedRow key={p.workout.id} item={p} />
          ))}
          {day.withheld.map((w) => (
            <WithheldRow key={w.id} session={w} />
          ))}
          {day.unplanned.map((a) => (
            <UnplannedRow key={a.id} activity={a} />
          ))}
        </ul>
      )}
    </li>
  )
}

export default function WeekPage() {
  const athleteId = useViewer((s) => s.athleteId)
  const data = useLaree((s) => s.data)
  const [params, setParams] = useSearchParams()
  const today = currentDay()
  const nowWeek = currentWeek()

  const offset = clampWeekOffset(parseWeekOffset(params.get('w')) ?? 0, PLAN_WEEKS_AHEAD)
  const week = nowWeek + offset
  const { firstDay, lastDay } = weekRange(week)

  // A bad or out-of-range value is dropped or clamped and the address rewritten.
  const hasW = params.has('w')
  const canonical = offset === 0 ? null : String(offset)
  useEffect(() => {
    if (hasW && params.get('w') !== canonical) {
      const next = new URLSearchParams(params)
      if (canonical === null) next.delete('w')
      else next.set('w', canonical)
      setParams(next, { replace: true })
    }
  }, [hasW, canonical, params, setParams])

  const summary = useLaree((s) => selectWeek(s.data, athleteId, week, today))
  const races = useLaree((s) => selectRaces(s.data, athleteId))

  const lapState = useMemo(() => {
    const input: GamificationInput = {
      athleteId,
      today,
      planned: data.planned.filter((w) => w.athleteId === athleteId),
      activities: data.activities.filter((a) => a.athleteId === athleteId),
      checkIns: data.checkIns.filter((c) => c.athleteId === athleteId),
      kudos: data.kudos.filter((k) => k.athleteId === athleteId),
      thresholds: data.thresholds,
      races: data.races,
      phases: data.phases.filter((p) => p.athleteId === athleteId),
      excuses: data.excuses,
    }
    return lap(input, week)
  }, [data, athleteId, today, week])

  // Which way the last change of week went. Unset until then, so nothing slides on arrival.
  const [slide, setSlide] = useState<'next' | 'back'>()
  const go = (to: number) => {
    const next = new URLSearchParams(params)
    const o = clampWeekOffset(to, PLAN_WEEKS_AHEAD)
    if (o !== offset) setSlide(o > offset ? 'next' : 'back')
    if (o === 0) next.delete('w')
    else next.set('w', String(o))
    setParams(next, { replace: true })
  }

  const start = useRef<{ x: number; y: number } | null>(null)
  const onDown = (e: PointerEvent) => {
    start.current = { x: e.clientX, y: e.clientY }
  }
  const onUp = (e: PointerEvent) => {
    const s = start.current
    start.current = null
    if (!s) return
    const dx = e.clientX - s.x
    const dy = e.clientY - s.y
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < 2 * Math.abs(dy)) return
    go(offset + (dx < 0 ? 1 : -1))
  }

  const label = relativeWeekLabel(offset)
  const range = `${fmtDay(firstDay)} to ${fmtDay(lastDay)}`
  const isPast = lastDay < today
  const isFuture = firstDay > today
  const hasActivities = summary.days.some((d) => d.activities.length > 0)

  const sportRows = useMemo(() => {
    const m = new Map<Sport, { planned: number; done: number }>()
    const row = (s: Sport) => {
      let r = m.get(s)
      if (!r) {
        r = { planned: 0, done: 0 }
        m.set(s, r)
      }
      return r
    }
    for (const d of summary.days) {
      for (const p of d.planned) row(p.workout.sport).planned += p.workout.plannedDurationS
      for (const a of d.activities) row(a.sport).done += a.summary.durationS
    }
    // Running first, as everywhere.
    return SPORT_OPTIONS.flatMap(({ id }) => { const r = m.get(id); return r ? [[id, r] as const] : [] })
  }, [summary])

  const notes = summary.days.flatMap((d) =>
    d.planned.flatMap((p) => (p.workout.coachNote ? [{ id: p.workout.id, text: p.workout.coachNote }] : [])),
  )

  const pct = summary.compliance === null ? null : roundHalfAway(summary.compliance, 1)
  const target = summary.target
  const kind = summary.phase?.kind
  const phaseName = kind ? `${kind.charAt(0).toUpperCase()}${kind.slice(1)} phase` : null

  return (
    <div className={styles.page} onPointerDown={onDown} onPointerUp={onUp}>
      <header className={styles.head}>
        <IconButton aria-label="Previous week" onPress={() => go(offset - 1)} isDisabled={offset <= 1 - nowWeek}>
          <IconChevronLeft />
        </IconButton>
        <div className={styles.headText}>
          <h1 className={styles.title}>
            {label}
            <span className="sr-only">, </span>
            <span className={styles.range}>{range}</span>
          </h1>
          {phaseName ? <span className={styles.phase}>{phaseName}</span> : null}
        </div>
        <IconButton aria-label="Next week" onPress={() => go(offset + 1)} isDisabled={offset >= PLAN_WEEKS_AHEAD}>
          <IconChevronRight />
        </IconButton>
      </header>
      <output className={styles.sr} aria-live="polite">
        Showing {label.toLowerCase()}, {range}
      </output>
      {offset !== 0 ? (
        <Button variant="quiet" className={styles.back} onPress={() => go(0)}>
          This week
        </Button>
      ) : null}

      <div className={styles.lap}>
        <ErrorBoundary
          fallback={<div className={styles.tile}>The week&rsquo;s bars could not be drawn. The rest of the week is below.</div>}
        >
          <WeekBars lap={lapState} />
        </ErrorBoundary>
      </div>

      {summary.unplanned && isFuture ? (
        <EmptyState title="Nothing is planned for this week yet." headingLevel={2} />
      ) : summary.unplanned && isPast && !hasActivities ? (
        <EmptyState title="No activities this week." headingLevel={2} />
      ) : null}

      <ol key={week} className={styles.days} data-slide={slide} aria-label="Days of the week">
        {summary.days.map((d) => (
          <DayRow
            key={d.day}
            day={d}
            today={today}
            raceNames={races.filter((r) => r.day === d.day).map((r) => r.name)}
            notPlanned={summary.unplanned && d.day >= today}
          />
        ))}
      </ol>

      <Fold id="week-totals" title={<><span>Week total</span>
          {isPast && pct !== null ? (
            <StatusChip status={statusOf(bandOf(pct))} label={`${displayPct(pct)}%: ${BAND_LABELS[bandOf(pct)]}`} />
          ) : null}</>} className={styles.totals} headClassName={styles.totalsHead} note={fmtMinutesWords(summary.doneDurationS / 60)}>
        <dl className={styles.figures}>
          <div>
            <dt>Time done</dt>
            <dd data-testid="time-done">{fmtMinutesWords(summary.doneDurationS / 60)}</dd>
            <small data-testid="time-target">
              {target ? `Target ${fmtMinutesWords(target.hoursTarget * 60)}` : 'No target set'}
              {summary.plannedDurationS > 0 ? `, planned ${fmtMinutesWords(summary.plannedDurationS / 60)}` : ''}
            </small>
          </div>
          <div>
            <dt>Load done</dt>
            <dd data-testid="load-done">{Math.round(summary.doneLoad)}</dd>
            <small data-testid="load-target">
              {target ? `Target ${Math.round(target.loadTarget)}` : 'No target set'}
              {summary.plannedLoad > 0 ? `, planned ${Math.round(summary.plannedLoad)}` : ''}
            </small>
          </div>
        </dl>
        {sportRows.length > 0 ? (
          <ul className={styles.sports} aria-label="Time by sport, done against planned">
            {sportRows.map(([sport, r]) => (
              <li key={sport}>
                <span>{sportName(sport)}</span>
                <span>
                  {fmtMinutesWords(r.done / 60)} of {fmtMinutesWords(r.planned / 60)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </Fold>

      {notes.length > 0 ? (
        <Fold id="week-notes" title="Coach&apos;s note" className={styles.totals} headClassName={styles.totalsHead} note={notes.length}>
          <ul className={styles.notes}>
            {notes.map((n) => (
              <li key={n.id}>{n.text}</li>
            ))}
          </ul>
        </Fold>
      ) : null}

      {isPast ? <WeeklyRecapPanel athleteId={athleteId} weekStartDay={firstDay} /> : null}
    </div>
  )
}
