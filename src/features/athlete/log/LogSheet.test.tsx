import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useViewer } from '../../../app/viewer.ts'
import { currentDay } from '../../../data/selectors.ts'
import { useLaree } from '../../../data/store.ts'
import type { LareeData } from '../../../data/store.ts'
import { dayToIso, setNow } from '../../../domain/time.ts'
import { sessionName } from '../../shared/activity/format.ts'
import { LOG_MATCH_DRAFT } from '../today/logMatch.ts'
import { LogSheet } from './LogSheet.tsx'
import { buildSyncedActivity, defaultMatch, loadLine, matchOptions, NOT_PLANNED } from './logModel.ts'

const MONDAY_10AM_KL = Date.UTC(2026, 10, 9, 2)
const DAY_MS = 86_400_000
const ME = 'amir'

const data = (): LareeData => useLaree.getState().data
const mine = () => data().activities.filter((a) => a.athleteId === ME)

/** A fixed week in which Amir has a session to log today. */
function setUp(): void {
  for (let i = 0; i < 7; i++) {
    setNow(MONDAY_10AM_KL + i * DAY_MS)
    useLaree.getState().reset()
    useViewer.getState().viewAs(ME)
    const options = matchOptions(data(), ME, currentDay())
    if (options.some((o) => o.workout.day === currentDay() && !o.logged)) return
  }
  throw new Error('No day with an open session')
}

function Where() {
  const l = useLocation()
  return <output data-testid="where">{`${l.pathname}${l.search}`}</output>
}

function mount(entry = '/athlete/today?sheet=log') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/athlete/today" element={<LogSheet />} />
        <Route path="/athlete/progress" element={<h1>Progress</h1>} />
        <Route path="/athlete/activity/:id" element={<h1>Activity</h1>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  )
}

const where = () => screen.getByTestId('where').textContent

function fileInput(): HTMLInputElement {
  const el = document.querySelector('input[type="file"]')
  if (!el) throw new Error('no file input')
  return el as HTMLInputElement
}

function pick(file: File): void {
  const input = fileInput()
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  fireEvent.change(input)
}

const fixture = (name: string) => new Uint8Array(readFileSync(resolve(process.cwd(), 'src/io/import/__fixtures__', name)))

beforeEach(setUp)
afterEach(() => {
  cleanup()
  setNow(null)
  useViewer.setState({ coached: false })
})

describe('log sheet', () => {
  it('defaults to today session, offers Not planned, and shows a live load estimate with its method', () => {
    mount()
    const dialog = screen.getByRole('dialog', { name: 'Log a session' })
    const today = matchOptions(data(), ME, currentDay()).find((o) => o.workout.day === currentDay() && !o.logged)!
    const name = sessionName(today.workout.title, today.workout.sport)
    expect(within(dialog).getAllByText(new RegExp(`Today, .*, ${name}`)).length).toBeGreaterThan(0)
    const estimate = within(dialog).getByTestId('load-estimate').textContent ?? ''
    expect(estimate).toMatch(/^Load \d+, from .+, (high|medium|low) confidence$/)
    fireEvent.click(within(dialog).getByRole('button', { name: /Which session/ }))
    expect(screen.getByRole('option', { name: 'Not planned' })).toBeTruthy()
  })

  it('quick log saves an activity, closes the sheet and returns to Today', () => {
    mount()
    const before = mine().length
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mine().length).toBe(before + 1)
    const saved = mine().find((a) => a.source === 'manual' && a.title !== undefined && a.rpe === 5)!
    expect(saved).toBeTruthy()
    expect(saved.load.load).toBeGreaterThan(0)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(where()).toBe('/athlete/today')
  })

  it('uses the pre-matched session from Today, and clears the draft when the sheet closes', () => {
    const options = matchOptions(data(), ME, currentDay())
    const target = options[options.length - 1]!.workout
    useLaree.getState().setDraft(LOG_MATCH_DRAFT, { athleteId: ME, workoutId: target.id, chosenOn: currentDay() })
    const { unmount } = mount()
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getAllByText(new RegExp(sessionName(target.title, target.sport))).length).toBeGreaterThan(0)
    unmount()
    expect(data().drafts[LOG_MATCH_DRAFT]).toBeUndefined()
  })

  it('saves a ride in place of the planned run, and it counts as that run', () => {
    const run = matchOptions(data(), ME, currentDay())[0]!.workout
    useLaree.setState((st) => ({
      data: {
        ...st.data,
        planned: st.data.planned.map((p) => (p.id === run.id ? { ...p, sport: 'run' as const, title: 'Run: Easy run' } : p)),
        activities: st.data.activities.filter((a) => a.matchedWorkoutId !== run.id),
      },
    }))
    useLaree.getState().setDraft(LOG_MATCH_DRAFT, { athleteId: ME, workoutId: run.id, chosenOn: currentDay(), swapTo: 'bike' })
    mount()
    expect(screen.getByRole('radio', { name: 'Bike' }).getAttribute('aria-checked') ?? 'true').toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const saved = mine().find((a) => a.loggedFor === run.id)!
    expect(saved).toMatchObject({ sport: 'bike', title: 'Bike: Easy ride', matchedWorkoutId: run.id })
    expect(saved.complianceBand).not.toBe('unplanned')
    expect(data().planned.find((p) => p.id === run.id)!.sport).toBe('run')
  })

  it('refuses a zero duration with an inline message', () => {
    mount()
    const duration = screen.getByRole('textbox', { name: /Duration/ })
    fireEvent.change(duration, { target: { value: '0:00' } })
    fireEvent.blur(duration)
    const before = mine().length
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByText('Enter a duration of at least one minute.')).toBeTruthy()
    expect(mine().length).toBe(before)
  })

  it('imports a file: preview, then save', async () => {
    mount()
    fireEvent.click(screen.getByText('Import file'))
    const before = mine().length
    const ids = new Set(mine().map((a) => a.id))
    pick(new File([fixture('run.gpx')], 'easy-run.gpx'))
    const preview = await screen.findByTestId('import-preview', undefined, { timeout: 5000 })
    expect(within(preview).getByText('Run')).toBeTruthy()
    expect(within(preview).getByText('Laps')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mine().length).toBe(before + 1))
    const saved = mine().find((a) => !ids.has(a.id))!
    expect(saved.source).toBe('file')
    expect(saved.sport).toBe('run')
    expect(saved.load.load).toBeGreaterThanOrEqual(0)
    expect(where()).toBe('/athlete/today')
  })

  it('after Cancel, the next file reads normally even if the cancelled one finishes late', async () => {
    mount()
    fireEvent.click(screen.getByText('Import file'))
    // The first file's bytes arrive only when the test lets them, after Cancel and the next pick.
    let release: (b: ArrayBuffer) => void = () => undefined
    const slow = new File([fixture('run.gpx')], 'slow.gpx')
    Object.defineProperty(slow, 'arrayBuffer', {
      value: () => new Promise<ArrayBuffer>((r) => (release = r)),
    })
    pick(slow)
    expect(await screen.findByText('Reading slow.gpx')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    pick(new File([fixture('run.gpx')], 'second.gpx'))
    release(new TextEncoder().encode('late and ignored').buffer as ArrayBuffer)
    const preview = await screen.findByTestId('import-preview', undefined, { timeout: 5000 })
    expect(within(preview).getByText('Run')).toBeTruthy()
    expect(screen.queryByText(/Reading/)).toBeNull()
  })

  it('a failed import names the file, stores nothing and keeps the chosen session', async () => {
    const options = matchOptions(data(), ME, currentDay())
    const target = options[options.length - 1]!.workout
    useLaree.getState().setDraft(LOG_MATCH_DRAFT, { athleteId: ME, workoutId: target.id, chosenOn: currentDay() })
    mount()
    fireEvent.click(screen.getByText('Import file'))
    const before = JSON.stringify(data().activities)
    pick(new File([new TextEncoder().encode('just some notes')], 'notes.txt'))
    const error = await screen.findByTestId('import-error', undefined, { timeout: 5000 })
    expect(error.textContent).toContain('notes.txt')
    expect(JSON.stringify(data().activities)).toBe(before)
    expect(within(screen.getByRole('dialog')).getAllByText(new RegExp(sessionName(target.title, target.sport))).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true)
  })

  it('sync creates one simulated activity from the plan, the same every time', () => {
    mount()
    fireEvent.click(screen.getByText('Sync device'))
    expect(screen.getAllByText('Simulated').length).toBeGreaterThan(0)
    const before = mine().length
    const ids = new Set(mine().map((a) => a.id))
    const planned = matchOptions(data(), ME, currentDay()).find((o) => o.workout.day === currentDay() && !o.logged)!.workout
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }))
    expect(mine().length).toBe(before + 1)
    const synced = mine().find((a) => !ids.has(a.id))!
    expect(synced.source).toBe('simulatedDevice')
    expect(synced.summary.durationS).toBeGreaterThan(0)
    expect(where()).toBe('/athlete/today')
    const again = buildSyncedActivity({
      id: synced.id,
      athleteId: ME,
      day: synced.day,
      startMinute: synced.startMinute,
      sport: synced.sport,
      workout: planned,
      thresholds: {},
    })
    expect(again.summary.durationS).toBe(synced.summary.durationS)
  })

  it('keeps the first activity when a second file comes in on a day whose sessions are all logged', async () => {
    const day = currentDay()
    const run = data().planned.find((w) => w.athleteId === ME)!
    const logged = { ...mine()[0]!, id: 'morning', day, sport: 'run' as const, source: 'file' as const, startMinute: 360 }
    useLaree.setState((s) => ({
      data: {
        ...s.data,
        planned: [...s.data.planned.filter((w) => w.athleteId !== ME || w.day !== day), { ...run, id: 'only', day, sport: 'run', order: 0 }],
        activities: s.data.activities.filter((a) => a.athleteId !== ME || a.day !== day),
      },
    }))
    useLaree.getState().logActivity(logged)
    mount()
    fireEvent.click(screen.getByText('Import file'))
    const text = new TextDecoder().decode(fixture('run.gpx')).replace(/\d{4}-\d{2}-\d{2}T/g, `${dayToIso(day)}T`)
    pick(new File([text], 'evening.gpx'))
    const preview = await screen.findByTestId('import-preview', undefined, { timeout: 5000 })
    expect(within(preview).queryByText(/Saving replaces it/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mine().filter((a) => a.day === day)).toHaveLength(2))
    expect(mine().some((a) => a.id === 'morning')).toBe(true)
  })

  it('keeps the note and effort of a manual log when a file takes its place', async () => {
    const day = currentDay()
    const target = { ...data().planned.find((w) => w.athleteId === ME)!, id: 'target', day, sport: 'run' as const, order: 9 }
    useLaree.setState((s) => ({
      data: { ...s.data, planned: [...s.data.planned.filter((w) => w.athleteId !== ME || w.day !== day), target], activities: [] },
    }))
    const match = () => useLaree.getState().setDraft(LOG_MATCH_DRAFT, { athleteId: ME, workoutId: 'target', chosenOn: day })
    match()
    const first = mount()
    fireEvent.change(screen.getByRole('textbox', { name: /Note/ }), { target: { value: 'Shin felt fine' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    first.unmount()
    match()
    mount()
    fireEvent.click(screen.getByText('Import file'))
    const text = new TextDecoder().decode(fixture('run.gpx')).replace(/\d{4}-\d{2}-\d{2}T/g, `${dayToIso(day)}T`)
    pick(new File([text], 'run.gpx'))
    await screen.findByText(/keeps your effort and note/, undefined, { timeout: 5000 })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mine().map((a) => [a.source, a.notes, a.rpe])).toEqual([['file', 'Shin felt fine', 5]]))
  })

  it('credits the run the athlete chose, also after a swap is taken back', async () => {
    const day = currentDay()
    const base = { ...data().planned.find((w) => w.athleteId === ME)!, day, sport: 'run' as const, plannedDurationS: 1800 }
    const { startMinute: _, ...run } = base
    const planned = [{ ...run, id: 'one', order: 0, title: 'First' }, { ...run, id: 'two', order: 1, title: 'Second' }]
    useLaree.setState((s) => ({ data: { ...s.data, planned, activities: [] } }))
    const save = (sport: string) => {
      useLaree.getState().setDraft(LOG_MATCH_DRAFT, { athleteId: ME, workoutId: 'two', chosenOn: currentDay() })
      const { unmount } = mount()
      fireEvent.click(screen.getByRole('radio', { name: sport }))
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      unmount()
      return mine().map((a) => [a.sport, a.matchedWorkoutId])
    }
    expect(save('Swim')).toEqual([['swim', 'two']])
    expect(save('Run')).toEqual([['run', 'two']])
  })

  it('leaves the distance blank when the chosen run was already swapped', async () => {
    const day = currentDay()
    const target = { ...data().planned.find((w) => w.athleteId === ME)!, id: 'target', title: 'Ten', day, sport: 'run' as const, order: 9, plannedDistanceM: 10_000 }
    const swim = { ...mine()[0]!, id: 'swim', day, sport: 'swim' as const, source: 'manual' as const, loggedFor: 'target', matchedWorkoutId: 'target' }
    useLaree.setState((s) => ({ data: { ...s.data, planned: [target], activities: [swim] } }))
    mount()
    const choose = async (name: RegExp) => {
      fireEvent.click(screen.getByRole('button', { name: /Which session/ }))
      fireEvent.click(await screen.findByRole('option', { name }))
    }
    await choose(/Not planned/)
    await choose(/Ten/)
    expect(screen.getByText('What did you do?')).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: /Distance/ }).value).toBe('')
  })

  it('turns a huge file away without reading it', async () => {
    mount()
    fireEvent.click(screen.getByText('Import file'))
    const huge = new File(['x'], 'film.mp4')
    const read = vi.fn<() => Promise<ArrayBuffer>>()
    Object.defineProperties(huge, { size: { value: 2 * 1024 ** 3 }, arrayBuffer: { value: read } })
    pick(huge)
    expect((await screen.findByTestId('import-error')).textContent).toContain('2048.0 MB')
    expect(read).not.toHaveBeenCalled()
  })

  it.each([false, true])('offers to move a session to the day of the file, unless a coach owns the plan (coached: %s)', async (coached) => {
    useViewer.setState({ coached })
    const day = currentDay()
    const target = { ...data().planned.find((w) => w.athleteId === ME)!, id: 'target', day, sport: 'run' as const, order: 9 }
    useLaree.setState((s) => ({ data: { ...s.data, planned: [...s.data.planned, target] } }))
    useLaree.getState().setDraft(LOG_MATCH_DRAFT, { athleteId: ME, workoutId: 'target', chosenOn: day })
    mount()
    fireEvent.click(screen.getByText('Import file'))
    const text = new TextDecoder().decode(fixture('run.gpx')).replace(/\d{4}-\d{2}-\d{2}T/g, `${dayToIso(day - 2)}T`)
    pick(new File([text], 'run.gpx'))
    await screen.findByText(/but this file is from/, undefined, { timeout: 5000 })
    expect(screen.queryByRole('button', { name: /^Move to/ }) === null).toBe(coached)
    if (coached) return
    // A coach accepted in another tab after the choice: the session stays, and the file saves on its own.
    fireEvent.click(screen.getByRole('button', { name: /^Move to/ }))
    expect(screen.queryByText(/will save on its own/)).toBeNull()
    act(() => useViewer.setState({ coached: true }))
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }))
    await waitFor(() => expect(data().activities.some((a) => a.athleteId === ME && a.source === 'file')).toBe(true))
    expect(data().planned.find((w) => w.id === 'target')?.day).toBe(day)
    expect(data().activities.some((a) => a.matchedWorkoutId === 'target')).toBe(false)
  })

  it('starts on a session with only a quick log, which the file then completes, but not on one with a file', () => {
    const [option] = matchOptions(data(), ME, currentDay())
    const today = { ...option!, workout: { ...option!.workout, day: currentDay() }, logged: true }
    expect(defaultMatch([{ ...today, quick: true }], undefined, currentDay())).toBe(today.workout.id)
    expect(defaultMatch([{ ...today, quick: false }], undefined, currentDay())).toBe(NOT_PLANNED)
  })

  it('formats the load line', () => {
    expect(loadLine({ load: 61.6, method: 'pace', confidence: 'medium', intensity: 0.8 })).toBe(
      'Load 62, from pace, medium confidence',
    )
  })
})
