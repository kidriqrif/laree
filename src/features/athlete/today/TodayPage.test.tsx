import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useViewer } from '../../../app/viewer.ts'
import { currentDay } from '../../../data/selectors.ts'
import { useLaree } from '../../../data/store.ts'
import type { LareeData } from '../../../data/store.ts'
import { BAND_LABELS } from '../../../domain/metrics/compliance.ts'
import { setNow, weekOfDay } from '../../../domain/time.ts'
import type { Activity, DayOffset } from '../../../domain/types.ts'
import { useFinish } from './Finish.tsx'
import { LOG_MATCH_DRAFT, readLogMatch } from './logMatch.ts'
import TodayPage from './TodayPage.tsx'
import { durationWords, stepLines, raceLine, sessionName, todayModel } from './todayModel.ts'
import { sportHeading } from '../../shared/activity/format.ts'
import { QUIET_WAIT_MS } from './useStoreReady.ts'

// A fixed week, so the seed and "today" are the same on every run. Monday 9 Nov 2026, 10:00 in KL.
const MONDAY_10AM_KL = Date.UTC(2026, 10, 9, 2)
const DAY_MS = 86_400_000

function at(weekday: number): void {
  setNow(MONDAY_10AM_KL + weekday * DAY_MS)
  useLaree.getState().reset()
  useViewer.getState().viewAs('amir')
}

const data = (): LareeData => useLaree.getState().data
const amirPlanned = (day: DayOffset) => data().planned.filter((w) => w.athleteId === 'amir' && w.day === day)

/** The first weekday of the fixed week whose seed fits, so the tests follow the seed instead of guessing. */
function weekdayWhere(fits: (today: DayOffset) => boolean): number {
  for (let i = 1; i < 7; i++) {
    at(i)
    if (fits(currentDay())) return i
  }
  throw new Error('No seeded day fits')
}

// Amir has a session today and a logged session yesterday: every state below is derived from that day.
let weekday = -1
function setUp(): void {
  if (weekday < 0) {
    weekday = weekdayWhere((t) => {
      const yesterday = amirPlanned(t - 1)
      return (
        amirPlanned(t).length > 0 &&
        yesterday.length > 0 &&
        yesterday.every((w) => data().activities.some((a) => a.matchedWorkoutId === w.id))
      )
    })
  }
  at(weekday)
}

function setData(change: (d: LareeData) => Partial<LareeData>): void {
  useLaree.setState((s) => ({ data: { ...s.data, ...change(s.data) } }))
}

function Where() {
  const l = useLocation()
  return <output data-testid="where">{`${l.pathname}${l.search}`}</output>
}

function renderToday() {
  return render(
    <MemoryRouter initialEntries={['/athlete/today']}>
      <Routes>
        <Route path="/athlete/today" element={<TodayPage />} />
        <Route path="/athlete/workout/:workoutId" element={<h1>Workout</h1>} />
        <Route path="/athlete/activity/:activityId" element={<h1>Activity</h1>} />
        <Route path="/athlete/week" element={<h1>Week</h1>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  )
}

const kind = () => document.querySelector('[data-today]')?.getAttribute('data-today')

beforeEach(setUp)
afterEach(cleanup)
afterAll(() => setNow(null))

describe('TodayPage', () => {
  it('shows today as a bib card that links to the workout', () => {
    renderToday()
    const first = amirPlanned(currentDay()).toSorted((a, b) => a.order - b.order)[0]!
    expect(screen.getByRole('heading', { level: 1, name: 'Today' })).toBeTruthy()
    expect(kind()).toBe('sessions')

    const bibs = screen.getAllByTestId('today-session')
    expect(bibs.length).toBe(amirPlanned(currentDay()).length)
    const bib = bibs[0]!
    // One link whose name joins sport, title, duration and the key-session mark (A1 accessibility).
    const name = bib.getAttribute('aria-label') ?? ''
    expect(name.startsWith(`${sportHeading(first.sport)}. ${sessionName(first.title, first.sport)}.`)).toBe(true)
    expect(name).toContain(durationWords(first.plannedDurationS))
    expect(name.includes('Key session')).toBe(first.keySession === true)
    expect(bib.hasAttribute('aria-describedby')).toBe(Boolean(first.coachNote))

    fireEvent.click(bib)
    expect(screen.getByTestId('where').textContent).toBe(`/athlete/workout/${first.id}`)
  })

  it('"Log it" opens the log sheet with the session pre-matched', () => {
    renderToday()
    const first = amirPlanned(currentDay()).toSorted((a, b) => a.order - b.order)[0]!
    // One primary action on the screen.
    const logIt = screen.getByRole('button', { name: `Log it: ${sessionName(first.title, first.sport)}` })
    fireEvent.click(logIt)
    expect(screen.getByTestId('where').textContent).toBe('/athlete/today?sheet=log')
    // The session travels in app state, not in the URL (IA 9.2).
    expect(readLogMatch(data().drafts, 'amir', currentDay())?.workoutId).toBe(first.id)
    expect(data().drafts[LOG_MATCH_DRAFT]).toMatchObject({ athleteId: 'amir', workoutId: first.id })
  })

  it('shows the result once the session is done: band and load', () => {
    const t = currentDay()
    const w = amirPlanned(t).toSorted((a, b) => a.order - b.order)[0]!
    const past = data()
      .activities.filter((a) => a.athleteId === 'amir' && a.sport === w.sport && a.matchedWorkoutId)
      .at(-1)!
    const { matchedWorkoutId: _m, complianceBand: _c, ...base } = past
    const done: Activity = { ...base, id: 'today-test-done', day: t }
    act(() => useLaree.getState().logActivity(done))

    renderToday()
    const logged = data().activities.find((a) => a.id === done.id)!
    expect(logged.matchedWorkoutId).toBe(w.id)
    const bib = screen.getAllByTestId('today-session')[0]!
    expect(bib.getAttribute('aria-label')).toContain('Done in')
    expect(screen.getByText(BAND_LABELS[logged.complianceBand!])).toBeTruthy()
    expect(screen.getByText(/^Planned .*, load \d+$/)).toBeTruthy()
    expect(screen.getByRole('link', { name: `See activity: ${sessionName(w.title, w.sport)}` }).getAttribute('href')).toBe(
      `/athlete/activity/${done.id}`,
    )
    expect(screen.queryByRole('button', { name: `Log it: ${sessionName(w.title, w.sport)}` })).toBeNull()
  })

  it('offers yesterday’s missed session to log', () => {
    const missed = amirPlanned(currentDay() - 1)
    const ids = new Set(missed.map((w) => w.id))
    setData((d) => ({ activities: d.activities.filter((a) => !a.matchedWorkoutId || !ids.has(a.matchedWorkoutId)) }))

    renderToday()
    const rows = screen.getAllByTestId('missed-row')
    expect(rows.length).toBe(missed.length)
    expect(within(rows[0]!).getByText('Missed')).toBeTruthy()
    fireEvent.click(within(rows[0]!).getByRole('button', { name: /^Log it: yesterday/ }))
    expect(screen.getByTestId('where').textContent).toBe('/athlete/today?sheet=log')
    expect(ids.has(readLogMatch(data().drafts, 'amir', currentDay())?.workoutId ?? '')).toBe(true)
  })

  it('shows a rest day when the week has a plan and today is free', () => {
    const t = currentDay()
    setData((d) => ({ planned: d.planned.filter((w) => !(w.athleteId === 'amir' && w.day === t)) }))

    renderToday()
    expect(kind()).toBe('rest')
    expect(screen.getByTestId('rest-day')).toBeTruthy()
    expect(screen.getByText('Rest days count towards your streak.')).toBeTruthy()
    expect(screen.queryByTestId('today-session')).toBeNull()
  })

  it('says nothing is planned when the coach has not planned this week', () => {
    const week = weekOfDay(currentDay())
    setData((d) => ({ planned: d.planned.filter((w) => !(w.athleteId === 'amir' && weekOfDay(w.day) === week)) }))

    renderToday()
    expect(kind()).toBe('nothing-planned')
    const empty = screen.getByTestId('today-nothing-planned')
    expect(within(empty).getByText('Nothing planned today.')).toBeTruthy()
    expect(within(empty).getByText('Rest, or log something you did.')).toBeTruthy()
    fireEvent.click(within(empty).getByRole('button', { name: 'Log' }))
    expect(screen.getByTestId('where').textContent).toBe('/athlete/today?sheet=log')
    expect(readLogMatch(data().drafts, 'amir', currentDay())).toBeUndefined()
  })

  it('welcomes an athlete with nothing planned or logged yet', () => {
    setData((d) => ({
      planned: d.planned.filter((w) => w.athleteId !== 'amir'),
      activities: d.activities.filter((a) => a.athleteId !== 'amir'),
    }))

    renderToday()
    expect(kind()).toBe('first-time')
    expect(screen.getByTestId('today-first-time')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Your training starts here' })).toBeTruthy()
    // No empty lap or "next up" for a first visit.
    expect(screen.queryByRole('link', { name: /This week/ })).toBeNull()
  })

  it('shows the week lap, linking to Week', () => {
    renderToday()
    const lap = screen.getByRole('link', { name: /This week/ })
    fireEvent.click(lap)
    expect(screen.getByTestId('where').textContent).toBe('/athlete/week')
  })

  it('shows a quiet skeleton only when reading saved data takes over 300 ms', async () => {
    vi.useFakeTimers()
    const spy = vi.spyOn(useLaree.persist, 'hasHydrated').mockReturnValue(false)
    try {
      renderToday()
      expect(screen.queryByTestId('today-skeleton')).toBeNull()
      expect(screen.queryByTestId('today-session')).toBeNull()
      await act(async () => {
        vi.advanceTimersByTime(QUIET_WAIT_MS + 10)
      })
      expect(screen.getByTestId('today-skeleton')).toBeTruthy()
    } finally {
      spy.mockRestore()
      vi.useRealTimers()
    }
  })

  it('follows the athlete chosen in the viewer', () => {
    useViewer.getState().viewAs('danial')
    renderToday()
    const t = currentDay()
    expect(kind()).toBe(todayModel(data(), 'danial', t).kind)
  })
})

// Every badge seen, then one taken back: the store re-awards it under the same id, unseen.
const takeBack = (keep: (b: LareeData['badges'][number]) => boolean) =>
  setData((d) => {
    const badges = d.badges.filter(keep)
    return { badges, badgeSeen: { ...d.badgeSeen, amir: badges.map((b) => b.id) } }
  })
const slot = () => document.querySelector('[aria-live="polite"]:has([data-testid="badge-moment"])')

describe('badge moment on Today', () => {
  it('stays away while every badge is seen', () => {
    takeBack(() => true)
    renderToday()
    expect(screen.queryByTestId('badge-moment')).toBeNull()
  })

  it('shows under the session, in a live region, when a log earns a badge', async () => {
    // The next log re-awards the badge through the real gamification rules.
    const badge = data().badges.find((b) => b.athleteId === 'amir' && b.key !== 'coach-kudos')!
    takeBack((b) => b.id !== badge.id)
    renderToday()
    expect(screen.queryByTestId('badge-moment')).toBeNull()
    const first = amirPlanned(currentDay()).toSorted((a, b) => a.order - b.order)[0]!
    fireEvent.click(screen.getByRole('button', { name: `Log it: ${sessionName(first.title, first.sport)}` }))
    const dialog = await screen.findByRole('dialog', { name: 'Log a session' }, { timeout: 5000 })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    const moment = await screen.findByTestId('badge-moment', undefined, { timeout: 5000 })
    expect(moment.getAttribute('data-badge')).toBe(badge.key)
    expect(slot()).toBe(document.querySelector('[data-today]')?.children[1])
    fireEvent.click(within(moment).getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByTestId('badge-moment')).toBeNull()
    expect(data().badgeSeen.amir).toContain(badge.id)
  })

  it('shows when Coach’s kudos earn a badge', async () => {
    setData((d) => ({ kudos: d.kudos.filter((k) => k.athleteId !== 'amir') }))
    takeBack((b) => !(b.athleteId === 'amir' && b.key === 'coach-kudos'))
    renderToday()
    expect(screen.queryByTestId('badge-moment')).toBeNull()
    act(() => useLaree.getState().sendKudos({ athleteId: 'amir' }))
    const moment = await screen.findByTestId('badge-moment', undefined, { timeout: 5000 })
    expect(moment.getAttribute('data-badge')).toBe('coach-kudos')
    expect(slot()).toBeTruthy()
  })
})

describe('todayModel words', () => {
  it('formats the bib figure', () => {
    expect(durationWords(55 * 60)).toBe('55 min')
    expect(durationWords(90 * 60)).toBe('1 h 30 min')
  })

  it('writes the race countdown', () => {
    const race = { id: 'r', athleteId: 'amir', name: 'Tasik Olympic Tri', day: 128, priority: 'B' } as const
    expect(raceLine(race as never, 100)).toBe('Tasik Olympic Tri. B race. In 4 weeks.')
    expect(raceLine(race as never, 127)).toBe('Tasik Olympic Tri. B race. Tomorrow.')
  })

  it('drops a sport prefix the mark already shows', () => {
    expect(sessionName('Run: Easy run', 'run')).toBe('Easy run')
    expect(sessionName('Brick: bike then run', 'bike')).toBe('Brick: bike then run')
    expect(sessionName('Run:', 'run')).toBe('Run:')
  })

  it('writes each step on one line, with a repeat and its parts together', () => {
    const th = { ftpW: 250, thresholdPaceSPerKm: 270, cssSPer100m: 95, lthrBpm: 170 } as never
    expect(stepLines([], th)).toEqual([])
    expect(
      stepLines(
        [
          { id: 'w', kind: 'warmup', durationS: 600 },
          { id: 'm', kind: 'repeat', repeat: 3, steps: [{ id: 'i', kind: 'interval', durationS: 600 }, { id: 'e', kind: 'recovery', durationS: 120 }] },
        ],
        th,
      ),
    ).toEqual([
      { id: 'w', what: 'Warm-up', amount: '10 min' },
      { id: 'm', what: '3 times', amount: '10 min, 2 min easy' },
    ])
  })
})

describe('Today follows the day', () => {
  const lap = (fill: number) => ({ lanes: [{ sport: 'swim', fill, pct: fill * 100 }] }) as never
  const swim = (id: string) => ({ id, sport: 'swim', summary: { durationS: 2100 } }) as never
  const show = (reduce: boolean) => {
    vi.stubGlobal('matchMedia', () => ({ matches: reduce, addEventListener() {}, removeEventListener() {} }))
    return renderHook(({ list, l }) => useFinish(list, l), { initialProps: { list: [swim('a')], l: lap(0.5) } })
  }
  afterEach(() => vi.unstubAllGlobals())

  it('marks the one session saved while it is open, with the bar before and after', () => {
    const { result, rerender } = show(false)
    expect(result.current.finished).toBeNull()
    rerender({ list: [swim('a'), swim('b')], l: lap(0.8) })
    expect(result.current.finished).toMatchObject({ activity: { id: 'b' }, bar: { from: 0.5, to: 0.8, pct: 80 } })
    act(() => result.current.end())
    expect(result.current.finished).toBeNull()
  })

  it('stays still for a sync, a removal, and anyone who has turned motion off', () => {
    const synced = show(false)
    synced.rerender({ list: [swim('a'), swim('b'), swim('c')], l: lap(1) })
    expect(synced.result.current.finished).toBeNull()
    synced.rerender({ list: [swim('a')], l: lap(0.5) })
    expect(synced.result.current.finished).toBeNull()
    const still = show(true)
    still.rerender({ list: [swim('a'), swim('b')], l: lap(0.8) })
    expect(still.result.current.finished).toBeNull()
  })

  it('counts down only in the last week before a race', () => {
    const at = (days: number) => {
      const d = data()
      const day = currentDay()
      const races = [{ ...d.races.find((r) => r.athleteId === 'amir')!, day: day + days }]
      return todayModel({ ...d, races }, 'amir', day).raceDays
    }
    expect([8, 7, 1, 0].map(at)).toEqual([null, 7, 1, 0])
  })
})
