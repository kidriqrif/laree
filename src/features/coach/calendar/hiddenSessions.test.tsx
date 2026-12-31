import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HotkeyProvider } from '../../../app/keyboard/HotkeyProvider.tsx'
import { useViewer } from '../../../app/viewer.ts'
import { currentDay } from '../../../data/selectors.ts'
import { useLaree } from '../../../data/store.ts'
import { currentWeek, dayToDate, weekRange, weekdayIndex } from '../../../domain/time.ts'
import TodayPage from '../../athlete/today/TodayPage.tsx'
import WeekPage from '../../athlete/week/WeekPage.tsx'
import CalendarPage from './CalendarPage.tsx'
import { newSession } from './sessionModel.ts'

vi.mock('../../../app/mode.ts', () => ({ isLive: true }))

const FIRST = weekRange(currentWeek() + 1).firstDay
const nextWeek = () => useLaree.getState().data.planned.filter((p) => p.athleteId === 'amir' && p.day >= FIRST && p.day < FIRST + 7)

beforeEach(() => {
  localStorage.clear()
  useLaree.getState().reset()
  useViewer.setState({ role: 'coach', athleteId: 'amir', coachAthleteId: 'amir', chosen: true })
  useLaree.setState((s) => ({ data: { ...s.data, planned: s.data.planned.filter((p) => p.athleteId !== 'amir') } }))
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function calendar(path = '/coach/calendar/amir?w=1') {
  render(
    <RouterProvider
      router={createMemoryRouter([{ path: '/coach/calendar/:athleteId', element: <HotkeyProvider><CalendarPage /></HotkeyProvider> }], {
        initialEntries: [path],
      })}
    />,
  )
}

function write(box: string, text: string) {
  const input = screen.getByLabelText(box)
  fireEvent.change(input, { target: { value: text } })
  fireEvent.blur(input)
}

it('hides new sessions once the coach asks, and Show reveals one', () => {
  calendar()
  write('Add to Monday AM', 'run 1')
  expect(nextWeek().map((w) => w.hidden)).toEqual([undefined])
  fireEvent.click(screen.getByRole('switch', { name: 'Hide new sessions until I show them' }))
  write('Add to Tuesday AM', 'swim 1.30')
  expect(nextWeek().map((w) => [w.title, w.hidden])).toEqual([['Run', undefined], ['Swim', true]])
  fireEvent.click(screen.getByRole('button', { name: 'Show Swim to the athlete' }))
  expect(nextWeek().some((w) => w.hidden)).toBe(false)
  expect(screen.queryByRole('button', { name: /^Show / })).toBeNull()
  act(() => useLaree.getState().undo())
  expect(nextWeek().map((w) => w.hidden)).toEqual([undefined, true])
})

it('tells the athlete a session is coming instead of calling it a rest day', () => {
  const today = currentDay()
  const base = { athleteId: 'amir', order: 0, sport: 'run' as const }
  useLaree.setState((s) => ({
    data: { ...s.data, withheld: [{ ...base, id: 'a', day: today, startMinute: 1020 }, { ...base, id: 'b', day: today + 1, sport: 'bike' }] },
  }))
  render(<MemoryRouter><TodayPage /></MemoryRouter>)
  const page = document.body.textContent ?? ''
  expect(page).toContain('Run, PM')
  expect(page).toContain('TomorrowBike')
  expect(page).not.toContain('Rest day')
  expect(page).not.toContain('No plan this week')
  cleanup()
  render(<MemoryRouter><WeekPage /></MemoryRouter>)
  expect(screen.getAllByText('Coach will show you this session').length).toBeGreaterThan(0)
})

it('keeps a hidden session out of the flags, which the athlete can read', () => {
  // A Friday: the rule looks at the current week only.
  vi.useFakeTimers({ toFake: ['Date'], now: dayToDate(FIRST + 4).getTime() + 6 * 3_600_000 })
  const today = currentDay()
  expect(weekdayIndex(today)).toBe(4)
  const flagsWith = (hidden: boolean) => {
    const missed = [1, 2].map((back) => ({
      id: `m${back}`, athleteId: 'amir', day: today - back, order: 0, sport: 'run' as const, title: 'Secret hills', steps: [],
      plannedDurationS: 3600, plannedLoad: 60, keySession: true, ...(hidden ? { hidden } : {}),
    }))
    useLaree.setState((s) => ({ data: { ...s.data, planned: missed, activities: [], flagsState: {} } }))
    useLaree.getState().resettle(['amir'])
    return JSON.stringify(useLaree.getState().data.flagsState)
  }
  expect(flagsWith(false)).toContain('Secret hills')
  expect(flagsWith(true)).not.toContain('Secret hills')
})

it('links a logged activity to its hidden session without a score', () => {
  const today = currentDay()
  useLaree.setState((s) => {
    const run = s.data.activities.find((a) => a.athleteId === 'amir' && a.sport === 'run')!
    const { matchedWorkoutId: _m, complianceBand: _c, ...plain } = run
    return {
      data: {
        ...s.data,
        activities: [{ ...plain, day: today }],
        withheld: [{ id: 'later', athleteId: 'amir', day: today, order: 0, sport: 'run' }],
      },
    }
  })
  useLaree.getState().resettle(['amir'])
  const [a] = useLaree.getState().data.activities
  expect([a?.matchedWorkoutId, a?.complianceBand]).toEqual(['later', undefined])
})

it('hides every athlete’s copy, and Show reveals only the one on the page', () => {
  calendar()
  fireEvent.click(screen.getByRole('switch', { name: 'Hide new sessions until I show them' }))
  fireEvent.click(screen.getByText('Also write for: nobody else'))
  fireEvent.click(screen.getByRole('switch', { name: 'Danial' }))
  write('Add to Tuesday AM', 'swim 1.23')
  const copies = () => useLaree.getState().data.planned.filter((p) => p.title === 'Swim').map((p) => [p.athleteId, p.hidden])
  expect(copies()).toEqual([['amir', true], ['danial', true]])
  fireEvent.click(screen.getByRole('button', { name: 'Show Swim to the athlete' }))
  expect(copies()).toEqual([['amir', undefined], ['danial', true]])
})

it('gives no copy on a past day, even to someone ticked while another day was chosen', async () => {
  // A Friday, so the week has past days to go back to.
  vi.useFakeTimers({ toFake: ['Date'], now: dayToDate(FIRST + 4).getTime() + 6 * 3_600_000 })
  const monday = currentDay() - 4
  const past = { ...newSession([], 'amir', monday), title: 'Past run' }
  useLaree.setState((s) => ({ data: { ...s.data, planned: [past] } }))
  calendar('/coach/calendar/amir')
  const giveTo = async (last: RegExp) => {
    fireEvent.click(screen.getByRole('button', { name: /Past run/ }))
    const editor = within(await screen.findByTestId('session-editor'))
    const choose = async (name: RegExp) => {
      fireEvent.click(editor.getByRole('button', { name: /Day$|^Day/ }))
      fireEvent.click(await screen.findByRole('option', { name }))
    }
    await choose(/Friday/)
    fireEvent.click(editor.getByText('Give a copy to: nobody else'))
    fireEvent.click(editor.getByRole('switch', { name: 'Danial' }))
    if (last.source !== 'Friday') await choose(last)
    fireEvent.click(editor.getByRole('button', { name: 'Save session' }))
    return useLaree.getState().data.planned.map((p) => [p.athleteId, p.day - monday])
  }
  expect(await giveTo(/Monday/)).toEqual([['amir', 0]])
  // The same steps on a day still to come do give one.
  cleanup()
  calendar('/coach/calendar/amir')
  expect(await giveTo(/Friday/)).toEqual([['amir', 4], ['danial', 4]])
})
