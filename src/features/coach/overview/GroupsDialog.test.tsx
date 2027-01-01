import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { routes } from '../../../app/router.tsx'
import { groupNames, inGroups, setCoachNames, TEAM } from '../../../app/people.ts'
import { useLaree } from '../../../data/store.ts'
import { toastQueue } from '../../../ui/overlay/index.ts'

const groups = () => useLaree.getState().data.settings['coach']?.groups
const open = (path: string) => render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)

beforeEach(() => {
  useLaree.getState().reset()
  setCoachNames()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  toastQueue.clear()
})

it('stands each group together in the lists, by name, with the rest last', () => {
  setCoachNames(undefined, { irfan: 'Elites', danial: 'Midrange' })
  expect(TEAM.map((a) => a.id)).toEqual(['irfan', 'danial', 'amir'])
  expect(groupNames()).toEqual(['Elites', 'Midrange'])
  expect(inGroups(TEAM).map((g) => [g.name, g.people.length])).toEqual([['Elites', 1], ['Midrange', 1], ['No group', 1]])
  setCoachNames()
  expect(TEAM.map((a) => a.id)).toEqual(['amir', 'danial', 'irfan'])
  expect(inGroups(TEAM).map((g) => g.name)).toEqual([undefined])
})

it('makes, renames and deletes a group, and undo brings it back', async () => {
  open('/coach/overview')
  fireEvent.click(await screen.findByRole('button', { name: 'Groups' }, { timeout: 25000 }))
  const dialog = await screen.findByRole('dialog', { name: 'New group' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  expect(within(dialog).getByText('Give the group a name.')).toBeTruthy()
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: 'no group' } })
  expect(within(dialog).getByText('You already have a group called No group.')).toBeTruthy()
  expect(groups()).toBeUndefined()

  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Name' }), { target: { value: ' Midrange ' } })
  fireEvent.click(within(dialog).getByRole('switch', { name: 'Danial' }))
  fireEvent.click(within(dialog).getByRole('switch', { name: 'Irfan' }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  expect(groups()).toEqual({ danial: 'Midrange', irfan: 'Midrange' })

  // The same name in other letters would be the same group to the coach.
  fireEvent.click(await screen.findByRole('button', { name: 'New group' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'midrange' } })
  fireEvent.click(screen.getByRole('switch', { name: 'Amir' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByText('You already have a group called Midrange.')).toBeTruthy()
  // Moving someone takes them out of the group they were in.
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Elites' } })
  fireEvent.click(screen.getByRole('switch', { name: 'Irfan (now in Midrange)' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(groups()).toEqual({ danial: 'Midrange', amir: 'Elites', irfan: 'Elites' })

  fireEvent.click(await screen.findByRole('button', { name: 'Change Elites' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Race squad' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(groups()).toEqual({ danial: 'Midrange', amir: 'Race squad', irfan: 'Race squad' })

  fireEvent.click(await screen.findByRole('button', { name: 'Change Race squad' }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete group' }))
  expect(groups()).toEqual({ danial: 'Midrange' })
  act(() => toastQueue.visibleToasts[0]?.content.onAction?.())
  expect(groups()).toEqual({ danial: 'Midrange', amir: 'Race squad', irfan: 'Race squad' })
})

it('ticks a whole group at once when writing a session', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  useLaree.getState().setSettings('coach', { groups: { danial: 'Midrange', irfan: 'Midrange' } })
  open('/coach/calendar/amir?w=1')
  fireEvent.click(await screen.findByText('Also write for: nobody else', {}, { timeout: 25000 }))
  fireEvent.click(screen.getByRole('switch', { name: 'Everyone in Midrange' }))
  expect(screen.getByText('Also write for: Danial and Irfan')).toBeTruthy()
  fireEvent.click(screen.getByRole('switch', { name: 'Danial' }))
  expect((screen.getByRole('switch', { name: 'Everyone in Midrange' }) as HTMLInputElement).checked).toBe(false)
  expect(screen.getByText('Also write for: Irfan')).toBeTruthy()
})

it('turns dark mode on and off from the coach sidebar', async () => {
  open('/coach/overview')
  fireEvent.click(await screen.findByRole('switch', { name: 'Dark mode' }, { timeout: 25000 }))
  await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('dark'))
  fireEvent.click(screen.getByRole('switch', { name: 'Dark mode' }))
  await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('light'))
})
