import { useId, useState } from 'react'
import type { ComponentPropsWithoutRef } from 'react'
import { lapText, plannedHoursText, SPORT_NAMES } from '../domain/gamification.ts'
import type { LapState } from '../domain/gamification.ts'
import { displayPct } from '../domain/metrics/compliance.ts'
import { SPORT_LABEL, SportGlyph, StatusGlyph } from '../ui/core/glyphs.tsx'
import styles from './WeekBars.module.css'

export interface WeekBarsProps extends Omit<ComponentPropsWithoutRef<'figure'>, 'children'> {
  /** The week so far, from `lap()` in src/domain/gamification.ts. */
  lap: LapState
}

const hm = (seconds: number): string => {
  const m = Math.round(seconds / 60)
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}
const width = (share: number): string => `${Math.min(1, Math.max(0, share)) * 100}%`

/**
 * The week's planned load done so far, one bar per sport, with a line where the plan expects the athlete
 * today. The drawing is hidden from assistive tech: the figure is named by the short text and lists the rest.
 */
export function WeekBars({ lap: l, className, ...rest }: WeekBarsProps) {
  const nameId = useId()
  const text = lapText(l)
  const empty = l.lanes.length === 0
  const future = l.status === 'future'

  // Read out after a change, as after a save, never on first render.
  const [seen, setSeen] = useState(text.short)
  const [spoken, setSpoken] = useState('')
  if (seen !== text.short) {
    setSeen(text.short)
    setSpoken(text.short)
  }

  return (
    <figure {...rest} className={[styles.figure, className].filter(Boolean).join(' ')} data-status={l.status} aria-labelledby={nameId}>
      <figcaption id={nameId} className="sr-only">
        {text.short}
      </figcaption>
      {empty ? (
        <p className={styles.note} aria-hidden="true">
          No plan this week
        </p>
      ) : (
        <div aria-hidden="true">
          <p className={styles.head}>
            <strong>{future ? plannedHoursText(l) : `${displayPct(l.lapPct)}%`}</strong>
            <span>{future ? 'planned' : 'of the plan done'}</span>
            {l.expectedPct === null ? null : <span className={styles.expected}>Plan by today {displayPct(l.expectedPct)}%</span>}
          </p>
          <ul className={styles.rows}>
            {l.lanes.map((x) => (
              <li key={x.sport} className={styles.row} data-sport={x.sport} data-over={x.over || undefined}>
                <SportGlyph sport={x.sport} size={18} />
                <span>{SPORT_LABEL[x.sport]}</span>
                <span className={styles.track}>
                  <span className={styles.fill} data-part="fill" style={{ inlineSize: width(x.fill) }} />
                  {x.light === null ? null : <span className={styles.due} data-part="due" style={{ insetInlineStart: width(x.light) }} />}
                </span>
                <span className={styles.pct}>{future ? hm(x.plannedDurationS) : `${displayPct(x.pct)}%`}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {l.unlaned.length > 0 ? (
        <p className={styles.note} aria-hidden="true">
          {l.unlaned.map((u) => SPORT_NAMES[u.sport]).join(', ')}: not in this week&rsquo;s plan
        </p>
      ) : null}
      {l.status === 'past' && l.fullLap ? (
        <p className={styles.full}>
          <StatusGlyph status="on-plan" size={16} />
          Full week
        </p>
      ) : null}
      {l.status === 'past' && l.excused ? <p className={styles.note}>Excused</p> : null}
      {l.caution ? (
        <p className={styles.caution} aria-hidden="true">
          <StatusGlyph status="over" size={16} />
          That&rsquo;s more than planned. Coach can see it.
        </p>
      ) : null}
      {!empty || l.unlaned.length > 0 ? (
        <ul className="sr-only">
          {(empty ? [] : text.full).map((line) => (
            <li key={line}>{line}</li>
          ))}
          {l.unlaned.map((u) => (
            <li key={`unlaned-${u.sport}`}>{`${SPORT_NAMES[u.sport]}: not in this week's plan.`}</li>
          ))}
        </ul>
      ) : null}
      <output className="sr-only" aria-live="polite" aria-atomic="true">
        {spoken}
      </output>
    </figure>
  )
}
