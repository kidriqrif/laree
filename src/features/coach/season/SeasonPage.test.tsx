import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '../../../app/router.tsx'
import { useViewer } from '../../../app/viewer.ts'
import { currentDay } from '../../../data/selectors.ts'
import { useLaree } from '../../../data/store.ts'
import { currentWeek, dayToIso } from '../../../domain/time.ts'
import { toChanges } from './fill.ts'
import RaceDialog from './RaceDialog.tsx'
import { EMPTY_SEASON } from './SeasonPage.tsx'
import { changeMadeBy, putBack } from './seasonUndo.ts'

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

const clearAmir = () =>
  useLaree.setState((s) => ({
    data: {
      ...s.data,
      races: s.data.races.filter((r) => r.athleteId !== 'amir'),
      phases: s.data.phases.filter((p) => p.athleteId !== 'amir'),
    },
  }))

const raceBody = (priority: 'A' | 'B' | 'C', weeks: number, name: string) => ({
  athleteId: 'amir' as const,
  name,
  day: currentDay() + weeks * 7,
  sport: 'triathlon' as const,
  priority,
  distancesKm: [1.9, 90, 21.1],
})

const amirPhases = () => useLaree.getState().data.phases.filter((p) => p.athleteId === 'amir')
const amirPlanned = () => useLaree.getState().data.planned.filter((p) => p.athleteId === 'amir')

beforeEach(() => {
  localStorage.clear()
  useLaree.getState().reset()
  useViewer.setState({ role: 'coach', athleteId: 'amir', coachAthleteId: 'amir', chosen: true })
})
afterEach(cleanup)

const T = { timeout: 25000 }

describe('fill from library', () => {
  it("puts a session after the day's others and marks the long one as key", () => {
    const { templates, planned } = useLaree.getState().data
    const day = currentDay() + 1
    // A day that lost its middle session: its orders are 0 and 2.
    const others = [0, 2].map((order) => ({ ...planned[0]!, id: `p${order}`, athleteId: 'amir', day, order }))
    const cell = { key: 'c', week: 1, day, weekday: 0, kind: 'slot' as const, long: true, targetLoad: 0, templateId: templates[0]!.id }
    const week = { week: 1, phaseKind: 'build' as const, target: undefined, keptLoad: 0, cells: [cell] }
    expect(toChanges('amir', [week], templates, others)).toMatchObject([
      { kind: 'add', workout: { day, order: 3, keySession: true, title: templates[0]!.name, sourceTemplateId: templates[0]!.id } },
    ])
  })
})

describe('undoing a change to the season', () => {
  const race = (id: string) => useLaree.getState().data.races.find((r) => r.id === id)
  const remote = (id: string, change: object) =>
    useLaree.setState((s) => ({ data: { ...s.data, races: s.data.races.map((r) => (r.id === id ? { ...r, ...change } : r)) } }))

  it('puts a race back, also after a sync handed it back with its keys in another order', () => {
    const { id, name } = useLaree.getState().data.races[0]!
    const change = changeMadeBy(() => useLaree.getState().updateRace(id, { name: 'Renamed' }))!
    useLaree.setState((s) => ({
      data: { ...s.data, races: s.data.races.map((r) => Object.fromEntries(Object.entries(r).toReversed()) as unknown as typeof r) },
    }))
    expect(putBack(change)).toBe(true)
    expect(race(id)?.name).toBe(name)
  })

  it('leaves a race alone that another device changed since', () => {
    const { id } = useLaree.getState().data.races[0]!
    const change = changeMadeBy(() => useLaree.getState().updateRace(id, { name: 'Renamed' }))!
    remote(id, { goalTimeS: 12_345 })
    expect(putBack(change)).toBe(false)
    expect(race(id)).toMatchObject({ name: 'Renamed', goalTimeS: 12_345 })
  })
})

describe('Season page', () => {
  it('shows the empty season text with no races', async () => {
    clearAmir()
    renderAt('/coach/season/amir')
    expect(await screen.findByText(EMPTY_SEASON, undefined, T)).toBeTruthy()
    expect(EMPTY_SEASON).toBe('No races yet. Add the A race first. Laree builds the phases back from it.')
  })

  it('offers Derive phases for an A race and builds them', async () => {
    clearAmir()
    useLaree.getState().addRace(raceBody('A', 20, 'Test 70.3'))
    renderAt('/coach/season/amir')
    fireEvent.click(await screen.findByRole('button', { name: /Derive phases from Test 70.3/ }, T))
    await waitFor(() => expect(amirPhases().length).toBeGreaterThan(1))
    expect(amirPhases().some((p) => p.kind === 'race')).toBe(true)
  })

  it('adds a B race marker and moves no phase', async () => {
    const before = JSON.stringify(amirPhases())
    useLaree.getState().addRace(raceBody('B', 6, 'Tune-up Tri'))
    renderAt('/coach/season/amir')
    expect(await screen.findByText(/B race: Tune-up Tri/, undefined, T)).toBeTruthy()
    expect(JSON.stringify(amirPhases())).toBe(before)
  })

  async function openFill() {
    renderAt('/coach/season/amir')
    const table = await screen.findByRole('grid', { name: /Weekly targets for Amir/ }, T)
    const week = currentWeek() + 1
    const row = within(table)
      .getAllByRole('row')
      .find((r) => within(r).queryByText(new RegExp(`^Week ${week}\\b`)))
    expect(row).toBeTruthy()
    fireEvent.click(within(row as HTMLElement).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Fill from library' }))
    return await screen.findByRole('dialog', { name: 'Fill from library' }, T)
  }

  it('proposes workouts, applies them and undoes them', async () => {
    const dialog = await openFill()
    expect(within(dialog).getByText(/Proposed Load/)).toBeTruthy()
    const before = amirPlanned().length
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(amirPlanned().length).toBeGreaterThan(before))
    expect(await screen.findByRole('link', { name: 'Open the calendar' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(amirPlanned().length).toBe(before))
  })

  it('undoes a fill with Ctrl+Z', async () => {
    const dialog = await openFill()
    const before = amirPlanned().length
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(amirPlanned().length).toBeGreaterThan(before))
    act(() => {
      fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true })
    })
    await waitFor(() => expect(amirPlanned().length).toBe(before))
  })

  it('lets the coach swap one proposal before applying', async () => {
    const dialog = await openFill()
    const pickers = within(dialog).getAllByRole('button', { name: /Week \d+, \w+/ })
    const first = pickers[0] as HTMLElement
    const was = first.textContent
    fireEvent.click(first)
    const options = await screen.findAllByRole('option')
    const other = options.find((o) => o.textContent !== was && !(o.textContent ?? '').startsWith('None'))
    expect(other).toBeTruthy()
    fireEvent.click(other as HTMLElement)
    await waitFor(() =>
      expect((within(dialog).getAllByRole('button', { name: /Week \d+, \w+/ })[0] as HTMLElement).textContent).not.toBe(was),
    )
    const before = amirPlanned().length
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(amirPlanned().length).toBeGreaterThan(before))
  })

  it('refuses a second A race on the day another device moved this race to', async () => {
    clearAmir()
    const st = useLaree.getState()
    st.addRace(raceBody('A', 20, 'Main'))
    const id = st.addRace(raceBody('B', 10, 'Tune-up'))
    const race = (key: string) => useLaree.getState().data.races.find((r) => r.id === key)!
    const main = useLaree.getState().data.races.find((r) => r.name === 'Main')!
    const onSaved = vi.fn<() => void>()
    render(<RaceDialog isOpen onOpenChange={() => undefined} athleteId="amir" race={race(id)} record={(change) => change()} onSaved={onSaved} onDeleted={() => undefined} />)
    act(() => useLaree.getState().updateRace(id, { day: main.day }))
    fireEvent.click(screen.getByRole('radio', { name: /A race/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/Main is already the A race on/)).toBeTruthy()
    expect(onSaved).not.toHaveBeenCalled()
    expect(race(id)).toMatchObject({ priority: 'B', day: main.day })
  })

  it('undoes only what was done here, not a race another device added since', async () => {
    renderAt('/coach/season/amir')
    fireEvent.click(await screen.findByRole('button', { name: 'Add race' }, T))
    const dialog = await screen.findByRole('dialog', { name: 'Add race' }, T)
    fireEvent.change(within(dialog).getByRole('textbox', { name: /name/i }), { target: { value: 'Mine' } })
    fireEvent.change(dialog.querySelector('input[type="date"]') as HTMLElement, { target: { value: dayToIso(currentDay() + 40) } })
    fireEvent.click(within(dialog).getByRole('button', { name: /^(Add|Save)/ }))
    const names = () => useLaree.getState().data.races.filter((r) => r.athleteId === 'amir').map((r) => r.name)
    await waitFor(() => expect(names()).toContain('Mine'))
    act(() => {
      useLaree.setState((s) => ({ data: { ...s.data, races: [...s.data.races, { ...raceBody('B', 6, 'Theirs'), id: 'remote' }] } }))
    })
    const undo = () => act(() => void fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }))
    undo()
    expect(names()).not.toContain('Mine')
    expect(names()).toContain('Theirs')
    undo()
    expect(names()).toContain('Theirs')
  })
})
