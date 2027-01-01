import { Link } from 'react-router'
import { useViewer } from '../../../app/viewer.ts'
import { currentDay, earnedAwards, selectFitnessSeries, selectProgress, selectWeek } from '../../../data/selectors.ts'
import { ATHLETES } from '../../../app/people.ts'
import { useLaree } from '../../../data/store.ts'
import { hasHistory } from '../../../domain/flags.ts'
import { BADGE_KEYS } from '../../../domain/gamification.ts'
import type { BadgeKey } from '../../../domain/gamification.ts'
import { weekOfDay } from '../../../domain/time.ts'
import { Bars, Sparkline, fmtDay, fmtNumber } from '../../../charts/index.ts'
import type { BarDatum } from '../../../charts/index.ts'
import { Card, EmptyState, Fold } from '../../../ui/core/index.ts'
import { ErrorBoundary } from '../../../ui/core/ErrorBoundary.tsx'
import {
  BADGES,
  FITNESS_EXPLAINER,
  badgeFace,
  badgeFits,
  badgeLine,
  countdownRace,
  countdownText,
  countdownWeeks,
  formSentence,
  raceDayFitness,
  streakHeadline,
  streakSoFar,
  trendSentence,
} from './copy.ts'
import { usePhone } from '../../../app/useMedia.ts'
import styles from './ProgressPage.module.css'

const WINDOW_WEEKS = 16
const notDrawn = (name: string) => (
  <p className={styles.errorTile} role="alert">
    The {name} chart could not be drawn. The rest of this page is fine.
  </p>
)
const hoursText = (n: number) => `${fmtNumber(n, 1)} h`

const STATUS_TEXT = {
  counted: 'Counted towards your streak',
  below: 'Below 80%',
  excused: 'Excused by Coach. Your streak waited.',
  noPlan: 'No plan. Your streak waited.',
} as const

export default function ProgressPage() {
  const athleteId = useViewer((s) => s.athleteId)
  const data = useLaree((s) => s.data)
  const today = currentDay()
  const week = weekOfDay(today)

  const progress = selectProgress(data, athleteId, today)
  const series = selectFitnessSeries(data, athleteId, today)
  const awards = earnedAwards(data, athleteId, today).toSorted((a, b) => b.earnedDay - a.earnedDay)
  const races = data.races.filter((r) => r.athleteId === athleteId && r.day >= today).toSorted((a, b) => a.day - b.day)
  const hero = countdownRace(races, today)
  const others = races.filter((r) => r.id !== hero?.id)

  // Fitness over the last 16 weeks, completed days only.
  const startDay = Math.max(0, today - WINDOW_WEEKS * 7)
  const past = series.filter((p) => p.day >= startDay && p.day <= today)
  const first = past[0]
  const last = past.at(-1)
  const weeksSpan = Math.max(1, Math.round((today - startDay) / 7))
  const raceDayPoint = hero ? series.find((p) => p.day === hero.day) : undefined

  // Volume: hours done against the hours target, last 16 weeks.
  const firstWeek = Math.max(1, week - WINDOW_WEEKS + 1)
  const volume = (() => {
    const out: BarDatum[] = []
    for (let w = firstWeek; w <= week; w++) {
      const s = selectWeek(data, athleteId, w, today)
      out.push({
        key: `w${w}`,
        label: fmtDay(s.firstDay),
        value: s.doneDurationS / 3600,
        target: s.target ? s.target.hoursTarget : s.plannedDurationS > 0 ? s.plannedDurationS / 3600 : null,
        // This week is not over: drawn as "so far" and left out of the target count.
        partial: w === week,
      })
    }
    return out
  })()
  const recent = volume.slice(-5, -1)
  const recentDone = recent.reduce((t, b) => t + b.value, 0)
  const recentTarget = recent.reduce((t, b) => t + (b.target ?? 0), 0)

  const earnedKeys = new Set<BadgeKey>(awards.map((a) => a.key))
  const sports = ATHLETES.find((a) => a.id === athleteId)?.sports
  const locked = BADGE_KEYS.filter((k) => !earnedKeys.has(k) && (!sports || badgeFits(k, sports)))
  const activityIds = new Set(data.activities.filter((a) => a.athleteId === athleteId).map((a) => a.id))
  const streak = progress.streak
  const soFar = streakSoFar(streak)
  const weeksText = hero ? countdownWeeks(hero, today) : null
  const phone = usePhone()
  const meaning = last ? (
    <>
      {phone ? <p className={styles.muted}>{FITNESS_EXPLAINER}</p> : null}
      {!hasHistory(series, today) ? <p className={styles.muted}>Fitness takes about six weeks to settle, so read this loosely for now.</p> : null}
      {hero && raceDayPoint ? (
        <p className={styles.muted}>{raceDayFitness(raceDayPoint.fitness, last.fitness)}</p>
      ) : null}
      {progress.form ? <p className={styles.muted}>{formSentence(progress.form.form)}</p> : null}
    </>
  ) : null

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Progress</h1>

      {hero ? (
        <section className={styles.section} aria-labelledby="pr-race">
          <h2 id="pr-race" className={styles.heading}>Race</h2>
          <Card className={styles.race}>
            <p className={styles.countdown} data-testid="countdown">{countdownText(hero, today)}</p>
            <p className={styles.muted}>
              {fmtDay(hero.day)}, priority {hero.priority}
              {weeksText ? `. ${weeksText}.` : ''}
            </p>
            {others.length > 0 ? (
              <ul className={styles.races} aria-label="Other races">
                {others.map((r) => (
                  <li key={r.id}>
                    {r.name}, {fmtDay(r.day)}, priority {r.priority}
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </section>
      ) : null}

      <section className={styles.section} aria-labelledby="pr-fit">
        <h2 id="pr-fit" className={styles.heading}>Fitness</h2>
        <Card>
          {first && last ? (
            <>
              <p className={styles.sentence} data-testid="trend">{trendSentence(last.fitness, first.fitness, weeksSpan)}</p>
              {phone ? null : <p className={styles.muted}>{FITNESS_EXPLAINER}</p>}
              <ErrorBoundary fallback={notDrawn('Fitness')}>
                <div className={styles.spark}>
                  <Sparkline
                    values={past.map((p) => p.fitness)}
                    label={`Fitness, last ${weeksSpan} weeks`}
                    height={72}
                    color="var(--series-fitness)"
                  />
                </div>
              </ErrorBoundary>
              {phone ? (
                <details className={styles.more}>
                  <summary>What this means</summary>
                  {meaning}
                </details>
              ) : (
                meaning
              )}
            </>
          ) : (
            <p className={styles.muted}>There is no Fitness to show yet. Log a session and it will start to build.</p>
          )}
        </Card>
      </section>

      <Fold id="pr-vol" title="Volume" className={styles.section} headClassName={styles.heading} note={`${hoursText(recentDone)} of ${hoursText(recentTarget)}`}>
        <Card>
          {volume.some((b) => b.value > 0 || (b.target ?? 0) > 0) ? (
            <>
              <p className={styles.sentence}>
                Last {recent.length} finished weeks: {hoursText(recentDone)} done, {hoursText(recentTarget)} planned.
              </p>
              <ErrorBoundary fallback={notDrawn('volume')}>
                <Bars data={volume} title="Weekly hours against target" measure="Hours" valueHeading="Hours" formatValue={hoursText} height={180} />
              </ErrorBoundary>
              <Link className={styles.link} to="/athlete/week">Open this week</Link>
            </>
          ) : (
            <p className={styles.muted}>No weeks to show yet.</p>
          )}
        </Card>
      </Fold>

      <Fold id="pr-streak" title="Streak" className={styles.section} headClassName={styles.heading} note={`${streak.current} ${streak.current === 1 ? 'week' : 'weeks'}`}>
        <Card>
          <p className={styles.sentence} data-testid="streak">{streakHeadline(streak)}</p>
          <p className={styles.muted}>Best: {streak.best} {streak.best === 1 ? 'week' : 'weeks'}</p>
          {soFar ? <p className={styles.muted}>{soFar}</p> : null}
          <ol className={styles.weeks} aria-label="Weeks so far">
            {streak.weeks.map((w) => (
              <li key={w.week} className={styles.wk} data-status={w.status}>
                <span className="sr-only">
                  Week {w.week}: {w.status === 'below' && w.wc !== null ? `${Math.round(w.wc)}% this week` : STATUS_TEXT[w.status]}
                </span>
              </li>
            ))}
          </ol>
          <p className={styles.muted}>Filled is a week that counted. An open box is a week under 80%. A dashed box paused the streak.</p>
        </Card>
      </Fold>

      <Fold id="pr-badges" title="Badges" className={styles.section} headClassName={styles.heading} note={awards.length}>
        {awards.length === 0 ? (
          <EmptyState title="No badges yet" description="Badges come from real milestones, like your first 100 km week." />
        ) : (
          <ul className={styles.shelf} aria-label="Earned badges">
            {awards.map((a) => {
              const info = BADGES[a.key]
              return (
                <li key={a.id} className={styles.badge} data-badge={a.key}>
                  <span className={styles.face} data-numeric>{badgeFace(a, data.races)}</span>
                  <div>
                    <strong>{info.name}</strong>
                  <span className={styles.muted}> {fmtDay(a.earnedDay)}</span>
                  <p className={styles.line}>{badgeLine(a)}</p>
                  {activityIds.has(a.sourceItemId) ? (
                    <Link className={styles.link} to={`/athlete/activity/${a.sourceItemId}`}>Open the activity</Link>
                  ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {locked.length > 0 ? (
          <Card className={styles.locked}>
            <h3 className={styles.sub}>Still to earn</h3>
            <ul aria-label="Badges not yet earned">
              {locked.map((k) => (
                <li key={k} data-locked={k}>
                  <strong>{BADGES[k].name}</strong>
                  <span className={styles.muted}>{BADGES[k].how}</span>
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
      </Fold>
    </div>
  )
}
