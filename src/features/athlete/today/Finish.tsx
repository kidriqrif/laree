import { useCallback, useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { LapState } from '../../../domain/gamification.ts'
import { displayPct } from '../../../domain/metrics/compliance.ts'
import type { Activity } from '../../../domain/types.ts'
import { SportGlyph } from '../../../ui/core/glyphs.tsx'
import { durationWords, sportKey, sportName } from './todayModel.ts'
import styles from './Finish.module.css'

/** A little over the animation in Finish.module.css, for a browser that never reports its end. */
const LONGEST_MS = 2600

const canMove = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === false

export interface Finished {
  activity: Activity
  /** The sport's share of the week's plan before and after, 0 to 1. Undefined when the week has none of it planned. */
  bar?: { from: number; to: number; pct: number }
}

/**
 * The session just saved while this screen is open. Several new ones at once are a sync, not a save.
 */
export function useFinish(activities: readonly Activity[], lap: LapState) {
  const [seen, setSeen] = useState({ activities, lap })
  const [finished, setFinished] = useState<Finished | null>(null)
  if (seen.activities !== activities) {
    setSeen({ activities, lap })
    const known = new Set(seen.activities.map((a) => a.id))
    const added = activities.filter((a) => !known.has(a.id))
    const activity = added[0]
    if (added.length === 1 && activity && canMove()) {
      const lane = lap.lanes.find((l) => l.sport === activity.sport)
      const before = seen.lap.lanes.find((l) => l.sport === activity.sport)
      setFinished({ activity, ...(lane ? { bar: { from: before?.fill ?? 0, to: lane.fill, pct: lane.pct } } : {}) })
    }
  }
  return { finished, end: useCallback(() => setFinished(null), []) }
}

/** The sport's colour fills the screen with "Done", the time and the week's bar growing, then clears. A tap or a key skips it. */
export function Finish({ finished: { activity: a, bar }, onEnd }: { finished: Finished; onEnd: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onEnd, LONGEST_MS)
    window.addEventListener('keydown', onEnd)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('keydown', onEnd)
    }
  }, [onEnd])
  const glyph = sportKey(a.sport)
  // The saved message already says this to a screen reader.
  return createPortal(
    <div data-register="athlete" className={styles.finish} data-sport={a.sport} data-testid="finish" aria-hidden="true" onClick={onEnd} onAnimationEnd={(e) => e.target === e.currentTarget && onEnd()}>
      {glyph ? <SportGlyph sport={glyph} size={56} /> : null}
      <span className={styles.word}>Done</span>
      <span className={styles.time}>{durationWords(a.summary.durationS)}</span>
      {bar ? (
        <span className={styles.week}>
          <span className={styles.track}>
            <span className={styles.grow} style={{ '--from': bar.from, '--to': bar.to } as CSSProperties} />
          </span>
          {displayPct(bar.pct)}% of this week&rsquo;s {sportName(a.sport).toLowerCase()}
        </span>
      ) : null}
    </div>,
    document.body,
  )
}
