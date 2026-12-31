import { useInRouterContext, useNavigate } from 'react-router'
import { useViewer } from '../../../app/viewer.ts'
import { selectUnseenBadges } from '../../../data/selectors.ts'
import { useLaree } from '../../../data/store.ts'
import { dayToDate } from '../../../domain/time.ts'
import type { BadgeAward, BadgeKey } from '../../../domain/gamification.ts'
import { Button } from '../../../ui/core/index.ts'
import { BADGES, badgeFace, badgeLine } from '../progress/copy.ts'
import styles from './BadgeMoment.module.css'

const dateText = (day: number): string =>
  dayToDate(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

function Moment({ award, onDone, onSee }: { award: BadgeAward; onDone: () => void; onSee: () => void }) {
  const races = useLaree((s) => s.data.races)
  const info = BADGES[award.key]
  return (
    <section className={styles.moment} aria-label="New badge" data-testid="badge-moment" data-badge={award.key}>
      <div className={styles.text}>
        <p>New badge</p>
        <p className={styles.face} data-numeric>
          {badgeFace(award, races)}
        </p>
        <h2 className={styles.name}>{info.name}</h2>
        <p className={styles.line}>{badgeLine(award)}</p>
        <p className={styles.date}>{dateText(award.earnedDay)}</p>
      </div>
      <div className={styles.actions}>
        <Button variant="secondary" onPress={onSee}>
          See your badges
        </Button>
        <Button variant="quiet" onPress={onDone}>
          Dismiss
        </Button>
      </div>
    </section>
  )
}

function Inner() {
  const athleteId = useViewer((s) => s.athleteId)
  const unseen = useLaree((s) => selectUnseenBadges(s.data, athleteId))
  const markSeen = useLaree((s) => s.markBadgesSeen)
  const navigate = useNavigate()
  // Saved data can hold a badge key this version no longer has; those are skipped, not drawn.
  const first = unseen.find((b) => Object.hasOwn(BADGES, b.key))
  if (!first) return null
  const award: BadgeAward = {
    id: first.id,
    athleteId: first.athleteId,
    key: first.key as BadgeKey,
    earnedDay: first.earnedDay,
    sourceItemId: first.sourceItemId ?? '',
  }
  return (
    <Moment
      key={award.id}
      award={award}
      onDone={() => markSeen(athleteId, [award.id])}
      onSee={() => {
        markSeen(athleteId, [award.id])
        void navigate('/athlete/progress')
      }}
    />
  )
}

/**
 * The badge moment (A10): an inline card that shows each unseen badge once, one after another,
 * whether a log or Coach's kudos earned it. It is not modal, so it never takes focus. Today loads it
 * at the top of its body inside a polite live region, so a new badge is announced.
 */
export function BadgeMoment() {
  return useInRouterContext() ? <Inner /> : null
}
