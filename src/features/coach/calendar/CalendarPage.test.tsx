import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '../../../app/router.tsx'
import { useViewer } from '../../../app/viewer.ts'
import { currentDay, selectWeek } from '../../../data/selectors.ts'
import { useLaree } from '../../../data/store.ts'
import { toastQueue } from '../../../ui/overlay/index.ts'
import { currentWeek, weekRange } from '../../../domain/time.ts'
import type { PlannedWorkout } from '../../../domain/types.ts'
import { summariseSteps } from './sessionModel.ts'

const NEXT = currentWeek() + 1
const FIRST = weekRange(NEXT).firstDay

function session(id: string, day: number, title: string, minutes: number, load: number): PlannedWorkout {
  return {
    id,
    athleteId: 'amir',
    day,
    order: 0,
    sport: 'run',
    title,
    steps: [],
    plannedDurationS: minutes * 60,
    plannedLoad: load,
    keySession: false,
  }
}

/** Next week for Amir holds exactly two known sessions: Monday and Wednesday. */
function seedNextWeek() {
  useLaree.setState((s) => ({
    data: {
      ...s.data,
      planned: [
        ...s.data.planned.filter((p) => !(p.athleteId === 'amir' && p.day >= FIRST && p.day < FIRST + 7)),
        session('t-mon', FIRST, 'Threshold run', 60, 80),
        session('t-wed', FIRST + 2, 'Easy run', 30, 25),
      ],
    },
  }))
}

const planned = (id: string) => useLaree.getState().data.planned.find((p) => p.id === id)

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  localStorage.clear()
  useLaree.getState().reset()
  useViewer.setState({ role: 'coach', athleteId: 'amir', coachAthleteId: 'amir', chosen: true })
  seedNextWeek()
})
afterEach(() => {
  cleanup()
  toastQueue.clear()
})

const grid = () => screen.findByRole('group', { name: /sessions by day/i }, { timeout: 25000 })

/** Pick a session up with m, press the arrows `steps` times and press `end`. */
async function keyboardMove(title: string, steps: number, end: 'Enter' | 'Escape' = 'Enter') {
  const g = await grid()
  // The grid can be on screen a moment before its rows are, so wait for the row.
  const row = await within(g).findByRole('row', { name: new RegExp(title) })
  row.focus()
  fireEvent.keyDown(row, { key: 'm' })
  const button = within(row).getByRole('button', { name: new RegExp(`Move ${title}`) })
  await waitFor(() => expect(g.getAttribute('data-moving')).toBe(''))
  for (let i = 0; i < Math.abs(steps); i++) fireEvent.keyDown(button, { key: steps > 0 ? 'ArrowRight' : 'ArrowLeft' })
  fireEvent.keyDown(button, { key: end })
}

describe('Calendar page', () => {
  it('shows seven days for the chosen athlete and keeps the week in the URL', async () => {
    const router = renderAt('/coach/calendar/amir?w=1')
    const g = await grid()
    // Day headings sit straight under the h1, so the outline does not skip a level.
    expect(within(g).getAllByRole('heading', { level: 2 })).toHaveLength(7)
    expect(await within(g).findByText('Threshold run')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
    await waitFor(() => expect(router.state.location.search).toBe('?w=2'))
    fireEvent.click(screen.getByRole('button', { name: 'Today' }))
    await waitFor(() => expect(router.state.location.search).toBe(''))
  })

  it('names how a finished session went in words', async () => {
    renderAt('/coach/calendar/amir?w=-1')
    const g = await grid()
    expect(within(g).getAllByTitle('On plan').length).toBeGreaterThan(0)
  })

  it('writes the remembered athlete into the address', async () => {
    useViewer.setState({ coachAthleteId: 'danial' })
    const router = renderAt('/coach/calendar')
    await grid()
    await waitFor(() => expect(router.state.location.pathname).toBe('/coach/calendar/danial'))
  })

  it('steps between athletes with ] and [', async () => {
    const router = renderAt('/coach/calendar/amir')
    await grid()
    fireEvent.keyDown(document.body, { key: ']' })
    await waitFor(() => expect(router.state.location.pathname).toBe('/coach/calendar/danial'))
    fireEvent.keyDown(document.body, { key: '[' })
    await waitFor(() => expect(router.state.location.pathname).toBe('/coach/calendar/amir'))
  })

  it('totals match the week and update after a move', async () => {
    renderAt('/coach/calendar/amir?w=1')
    await grid()
    const s = selectWeek(useLaree.getState().data, 'amir', NEXT, currentDay())
    expect(s.plannedLoad).toBe(105)
    expect(screen.getByTestId('week-planned-load').textContent).toBe('105')
    expect(screen.getByTestId('week-planned-time').textContent).toBe('1:30')
    const table = screen.getByRole('table', { name: /totals/i })
    const cells = () => within(table).getByRole('row', { name: /Planned load/ }).querySelectorAll('td')
    expect(cells()[0]?.textContent).toBe('80')
    await keyboardMove('Threshold run', 1)
    await waitFor(() => expect(planned('t-mon')?.day).toBe(FIRST + 1))
    expect(cells()[0]?.textContent).toBe('0')
    expect(cells()[1]?.textContent).toBe('80')
    expect(screen.getByTestId('week-planned-load').textContent).toBe('105')
  })

  it('moves a session with m, arrows and Enter, then Undo puts it back', async () => {
    renderAt('/coach/calendar/amir?w=1')
    await keyboardMove('Threshold run', 1)
    await waitFor(() => expect(planned('t-mon')?.day).toBe(FIRST + 1))
    expect(await screen.findByText(/Threshold run moved to Tuesday/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(planned('t-mon')?.day).toBe(FIRST))
  })

  it('Escape cancels a keyboard move', async () => {
    renderAt('/coach/calendar/amir?w=1')
    await keyboardMove('Threshold run', 1, 'Escape')
    expect(planned('t-mon')?.day).toBe(FIRST)
    expect(useLaree.getState().undoStack).toHaveLength(0)
  })

  it('asks before moving onto a day that has a session: swap', async () => {
    renderAt('/coach/calendar/amir?w=1')
    await keyboardMove('Threshold run', 2)
    const dialog = await screen.findByRole('dialog', { name: /already has a session/ })
    expect(planned('t-mon')?.day).toBe(FIRST)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Swap' }))
    await waitFor(() => expect(planned('t-mon')?.day).toBe(FIRST + 2))
    expect(planned('t-wed')?.day).toBe(FIRST)
    expect(useLaree.getState().undoStack).toHaveLength(1)
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(planned('t-mon')?.day).toBe(FIRST))
    expect(planned('t-wed')?.day).toBe(FIRST + 2)
  })

  it('keep both leaves two sessions on the day', async () => {
    renderAt('/coach/calendar/amir?w=1')
    await keyboardMove('Threshold run', 2)
    const dialog = await screen.findByRole('dialog', { name: /already has a session/ })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep both' }))
    await waitFor(() => expect(planned('t-mon')?.day).toBe(FIRST + 2))
    expect(planned('t-wed')?.day).toBe(FIRST + 2)
  })

  it('cancel on the conflict dialog changes nothing', async () => {
    renderAt('/coach/calendar/amir?w=1')
    await keyboardMove('Threshold run', 2)
    const dialog = await screen.findByRole('dialog', { name: /already has a session/ })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /already has a session/ })).toBeNull())
    expect(planned('t-mon')?.day).toBe(FIRST)
    expect(planned('t-wed')?.day).toBe(FIRST + 2)
    expect(useLaree.getState().undoStack).toHaveLength(0)
  })

  it('refuses to move onto a past day', async () => {
    const today = currentDay()
    if (today === weekRange(currentWeek()).firstDay) return // Monday: no earlier day in this week
    useLaree.setState((s) => ({
      data: { ...s.data, planned: [...s.data.planned, session('t-now', today, 'Today run', 40, 40)] },
    }))
    renderAt('/coach/calendar/amir')
    await keyboardMove('Today run', -1)
    expect(await screen.findByText("Past days can't take new sessions.")).toBeTruthy()
    expect(planned('t-now')?.day).toBe(today)
  })

  it('the editor changes sport, title, steps summary, duration and note, and saves', async () => {
    renderAt('/coach/calendar/amir?w=1')
    const g = await grid()
    fireEvent.click(await within(g).findByRole('button', { name: 'Threshold run' }))
    const drawer = await screen.findByRole('dialog', { name: 'Threshold run' })
    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Title' }), { target: { value: 'Hill repeats' } })
    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Steps summary' }), {
      target: { value: '6 x 2 min hard uphill' },
    })
    fireEvent.change(within(drawer).getByRole('textbox', { name: /Coach's note/ }), {
      target: { value: 'Keep it smooth' },
    })
    const duration = within(drawer).getByRole('textbox', { name: 'Duration' })
    fireEvent.change(duration, { target: { value: '1:30:00' } })
    fireEvent.blur(duration)
    fireEvent.click(within(drawer).getByRole('button', { name: /Sport/ }))
    fireEvent.click(await screen.findByRole('option', { name: 'Bike' }))
    fireEvent.click(within(drawer).getByRole('button', { name: 'Save session' }))
    await waitFor(() => expect(planned('t-mon')?.title).toBe('Hill repeats'))
    const w = planned('t-mon')!
    expect(w.sport).toBe('bike')
    expect(w.plannedDurationS).toBe(5400)
    expect(w.coachNote).toBe('Keep it smooth')
    expect(summariseSteps(w.steps)).toContain('6 x 2 min hard uphill')
    expect(await screen.findByText('Saved Hill repeats.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(planned('t-mon')?.title).toBe('Threshold run'))
  })

  it('refuses a zero duration and an empty title', async () => {
    renderAt('/coach/calendar/amir?w=1')
    const g = await grid()
    fireEvent.click(await within(g).findByRole('button', { name: 'Threshold run' }))
    const drawer = await screen.findByRole('dialog', { name: 'Threshold run' })
    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Title' }), { target: { value: ' ' } })
    const duration = within(drawer).getByRole('textbox', { name: 'Duration' })
    fireEvent.change(duration, { target: { value: '0' } })
    fireEvent.blur(duration)
    fireEvent.click(within(drawer).getByRole('button', { name: 'Save session' }))
    expect(await within(drawer).findByText('Give the session a title.')).toBeTruthy()
    expect(within(drawer).getByText('Duration must be more than zero.')).toBeTruthy()
    expect(planned('t-mon')?.title).toBe('Threshold run')
  })

  it('saves only what was changed here, and keeps an edit that arrives while it is open', async () => {
    renderAt('/coach/calendar/amir?w=1')
    fireEvent.click(await within(await grid()).findByRole('button', { name: 'Threshold run' }))
    const drawer = await screen.findByRole('dialog', { name: 'Threshold run' })
    fireEvent.change(within(drawer).getByRole('textbox', { name: "Coach's note" }), { target: { value: 'Take it easy' } })
    act(() => {
      useLaree.setState((s) => ({
        data: { ...s.data, planned: s.data.planned.map((p) => (p.id === 't-mon' ? { ...p, title: 'Hill repeats', plannedDurationS: 4200 } : p)) },
      }))
    })
    fireEvent.click(within(drawer).getByRole('button', { name: 'Save session' }))
    await waitFor(() => expect(planned('t-mon')?.coachNote).toBe('Take it easy'))
    expect(planned('t-mon')).toMatchObject({ title: 'Hill repeats', plannedDurationS: 4200, plannedLoad: 80 })
  })

  it('asks before closing with unsaved changes', async () => {
    renderAt('/coach/calendar/amir?w=1')
    const g = await grid()
    fireEvent.click(await within(g).findByRole('button', { name: 'Threshold run' }))
    const drawer = await screen.findByRole('dialog', { name: 'Threshold run' })
    fireEvent.change(within(drawer).getByRole('textbox', { name: 'Title' }), { target: { value: 'Changed' } })
    fireEvent.click(within(drawer).getByRole('button', { name: 'Cancel' }))
    const ask = await screen.findByRole('alertdialog')
    fireEvent.click(within(ask).getByRole('button', { name: 'Discard changes' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Threshold run' })).toBeNull())
    expect(planned('t-mon')?.title).toBe('Threshold run')
  })

  it('n adds a session and opens it in the editor', async () => {
    renderAt('/coach/calendar/amir?w=1')
    await grid()
    const before = useLaree.getState().data.planned.length
    fireEvent.keyDown(document.body, { key: 'n' })
    await screen.findByRole('dialog', { name: 'New run' })
    expect(useLaree.getState().data.planned.length).toBe(before + 1)
  })

  describe('on a phone', () => {
    const week = `/coach/calendar/amir?w=1`
    const nextWeek = () => selectWeek(useLaree.getState().data, 'amir', NEXT, currentDay())
    const write = (box: string, text: string) => {
      const input = screen.getByLabelText(box)
      fireEvent.change(input, { target: { value: text } })
      fireEvent.blur(input)
      return input as HTMLInputElement
    }
    beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} })))
    afterEach(() => vi.unstubAllGlobals())

    it('writes a session into a box, keeps AM before PM, and undoes it in one step', async () => {
      renderAt(week)
      await screen.findByLabelText('Add to Tuesday PM')
      write('Add to Tuesday PM', 'BIKE 2.30')
      write('Add to Tuesday AM', 'RUN 2')
      expect(toastQueue.visibleToasts.map((t) => t.content.message)).toEqual(['Added Run, 2:00.'])
      // Only what was just written settles in, never a session that was already there.
      expect([...document.querySelectorAll('[data-fresh]')].map((x) => x.textContent)).toEqual(['Run2:00', 'Bike2:30'])
      const tuesday = nextWeek().days[1]?.planned.map((p) => p.workout)
      expect(tuesday?.map((w) => [w.title, w.plannedDurationS, w.startMinute])).toEqual([
        ['Run', 7200, 360],
        ['Bike', 9000, 1020],
      ])
      expect(screen.getByRole('list', { name: 'Sessions by day' }).textContent).toContain('4:30')
      act(() => useLaree.getState().undo())
      expect(nextWeek().days[1]?.planned.map((p) => [p.workout.title, p.workout.order])).toEqual([['Bike', 0]])
    })

    it('estimates a time for a distance at an easy pace when the athlete has no threshold pace', async () => {
      useLaree.setState((s) => ({ data: { ...s.data, thresholds: [] } }))
      renderAt(week)
      await screen.findByLabelText('Add to Friday AM')
      write('Add to Friday AM', 'easy 6km')
      expect(nextWeek().days[4]?.planned[0]?.workout).toMatchObject({ title: 'Easy run', plannedDistanceM: 6000, plannedDurationS: 2160 })
    })

    it('saves on Enter, but not on the Enter that accepts a composed word', async () => {
      renderAt(week)
      const input = await screen.findByLabelText('Add to Friday AM')
      fireEvent.change(input, { target: { value: 'run 1' } })
      fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
      fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
      expect(nextWeek().days[4]?.planned).toEqual([])
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(nextWeek().days[4]?.planned.map((p) => p.workout.title)).toEqual(['Run'])
    })

    it('keeps the words and says what is missing when it cannot read them', async () => {
      renderAt(week)
      await screen.findByLabelText('Add to Friday AM')
      const input = write('Add to Friday AM', 'hill')
      expect(input.value).toBe('hill')
      expect(screen.getByText(/Add a time or distance/)).toBeTruthy()
      expect(nextWeek().days[4]?.planned).toEqual([])
    })

    it('opens a session to edit, and moves it to PM', async () => {
      renderAt(week)
      fireEvent.click(await screen.findByRole('button', { name: /Threshold run/ }))
      await screen.findByRole('button', { name: 'Save session' })
      fireEvent.click(screen.getByRole('button', { name: /Time of day/ }))
      fireEvent.click(await screen.findByRole('option', { name: 'PM' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save session' }))
      expect(planned('t-mon')?.startMinute).toBe(1020)
    })

    it('puts the sets after a comma in the note, and shows them on the page', async () => {
      renderAt(week)
      await screen.findByLabelText('Add to Friday AM')
      write('Add to Friday AM', 'run 1.10, 15 x 1min')
      expect(nextWeek().days[4]?.planned[0]?.workout).toMatchObject({ plannedDurationS: 4200, coachNote: '15 x 1min' })
      expect(screen.getByText('15 x 1min')).toBeTruthy()
    })

    it('moves a session to another day in the editor, in its half of the day, and undoes it in one step', async () => {
      renderAt(week)
      await screen.findByLabelText('Add to Wednesday PM')
      write('Add to Wednesday PM', 'bike 2')
      write('Add to Monday AM', 'swim 1')
      fireEvent.click(screen.getByRole('button', { name: /^Swim/ }))
      await screen.findByRole('button', { name: 'Save session' })
      const length = screen.getByRole('textbox', { name: 'Duration' })
      fireEvent.change(length, { target: { value: '1.30' } })
      fireEvent.blur(length)
      fireEvent.click(screen.getByRole('button', { name: /Day$|^Day/ }))
      fireEvent.click(await screen.findByRole('option', { name: /Wednesday/ }))
      fireEvent.click(screen.getByRole('button', { name: 'Save session' }))
      expect(nextWeek().days[2]?.planned.map((p) => [p.workout.title, p.workout.plannedDurationS])).toEqual([
        ['Easy run', 1800],
        ['Swim', 5400],
        ['Bike', 7200],
      ])
      act(() => useLaree.getState().undo())
      expect(nextWeek().days[0]?.planned.map((p) => p.workout.title)).toEqual(['Threshold run', 'Swim'])
      expect(nextWeek().days[2]?.planned.map((p) => p.workout.title)).toEqual(['Easy run', 'Bike'])
    })

    it('saves the open box when the coach taps another athlete, and says so when it could not', async () => {
      renderAt(week)
      const type = async (box: string, text: string) => {
        const input = await screen.findByLabelText(box)
        act(() => input.focus())
        fireEvent.change(input, { target: { value: text } })
      }
      await type('Add to Friday AM', 'run 1')
      fireEvent.click(screen.getByRole('link', { name: 'Danial' }))
      await waitFor(() => expect(nextWeek().days[4]?.planned.map((p) => p.workout.title)).toEqual(['Run']))
      const messages = () => toastQueue.visibleToasts.map((t) => t.content.message)
      expect(messages()).toEqual(['Added Run, 1:00.'])
      await type('Add to Saturday AM', 'hill')
      fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
      await waitFor(() => expect(messages()).toContain('Not added: hill'))
    })

    it('saves the open box when the coach goes back', async () => {
      const router = renderAt('/coach/calendar/danial?w=1')
      await act(() => router.navigate(week))
      const input = await screen.findByLabelText('Add to Friday AM')
      act(() => input.focus())
      fireEvent.change(input, { target: { value: 'run 1' } })
      await act(() => router.navigate(-1))
      await waitFor(() => expect(router.state.location.pathname).toBe('/coach/calendar/danial'))
      expect(nextWeek().days[4]?.planned.map((p) => p.workout.title)).toEqual(['Run'])
    })

    it('writes one session for the ticked athletes, each with their own pace, and undoes it in one step', async () => {
      const friday = (id: 'amir' | 'danial' | 'irfan') =>
        selectWeek(useLaree.getState().data, id, NEXT, currentDay()).days[4]?.planned.map((p) => p.workout).filter((w) => w.title === 'Steady run') ?? []
      const router = renderAt(week)
      fireEvent.click(await screen.findByText('Also write for: nobody else'))
      fireEvent.click(screen.getByRole('switch', { name: 'Danial' }))
      write('Add to Friday AM', 'steady 12km, 5:00/km')
      expect(toastQueue.visibleToasts[0]?.content.message).toMatch(/^Added Steady run, .* for Amir and Danial\.$/)
      const [a, d] = [friday('amir')[0], friday('danial')[0]]
      expect([a?.plannedDistanceM, d?.plannedDistanceM, d?.coachNote]).toEqual([12000, 12000, '5:00/km'])
      expect(a?.id).not.toBe(d?.id)
      expect(a?.plannedDurationS).not.toBe(d?.plannedDurationS)
      expect(friday('irfan')).toEqual([])
      act(() => useLaree.getState().undo())
      expect([...friday('amir'), ...friday('danial')]).toEqual([])
      // The next athlete starts with nobody ticked, and so does this one afterwards.
      await act(() => router.navigate('/coach/calendar/danial?w=1'))
      expect(await screen.findByText('Also write for: nobody else')).toBeTruthy()
      await act(() => router.navigate(week))
      expect(await screen.findByText('Also write for: nobody else')).toBeTruthy()
    })

    it('swaps a run for a ride in one tap, keeping its time and load, and undoes it in one step', async () => {
      renderAt(week)
      const run = planned('t-mon')!
      fireEvent.click(await screen.findByRole('button', { name: /Threshold run/ }))
      fireEvent.click(await screen.findByRole('button', { name: 'Swap for a ride' }))
      const { plannedDurationS, plannedLoad, day } = run
      expect(planned('t-mon')).toMatchObject({ sport: 'bike', title: 'Threshold ride', plannedDurationS, plannedLoad, day })
      expect(screen.queryByTestId('session-editor')).toBeNull()
      act(() => useLaree.getState().undo())
      expect(planned('t-mon')).toEqual(run)
    })

    it('gives a copy of an edited session from the editor, which can then change on its own', async () => {
      renderAt(week)
      fireEvent.click(await screen.findByRole('button', { name: /Threshold run/ }))
      await screen.findByRole('button', { name: 'Save session' })
      fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Group run' } })
      fireEvent.click(screen.getByText('Give a copy to: nobody else'))
      fireEvent.click(within(screen.getByTestId('session-editor')).getByRole('switch', { name: 'Irfan' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save session' }))
      const copies = () => useLaree.getState().data.planned.filter((p) => p.title === 'Group run')
      expect(copies().map((p) => [p.athleteId, p.day, p.plannedDurationS])).toEqual([['amir', FIRST, 3600], ['irfan', FIRST, 3600]])
      const copy = copies()[1]!
      act(() => void useLaree.getState().applyPlanChanges([{ kind: 'update', id: copy.id, patch: { title: 'Easier run' } }], 'x'))
      expect(planned('t-mon')?.title).toBe('Group run')
    })

    it('switches athlete with a tab and keeps the week', async () => {
      const router = renderAt(week)
      const tabs = await screen.findByRole('navigation', { name: 'Athletes' })
      fireEvent.click(within(tabs).getByRole('link', { name: 'Danial' }))
      await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe('/coach/calendar/danial?w=1'))
    })
  })
})
