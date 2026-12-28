import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { personName } from '../../../app/people.ts'
import { routes } from '../../../app/router.tsx'
import { useViewer } from '../../../app/viewer.ts'
import { useLaree } from '../../../data/store.ts'

beforeEach(() => {
  localStorage.clear()
  useLaree.getState().reset()
  useViewer.setState({ role: 'coach', athleteId: 'amir', coachAthleteId: 'amir', chosen: true })
})
afterEach(cleanup)

const nickname = async (button: string, value: string) => {
  fireEvent.click(screen.getByRole('button', { name: button }))
  fireEvent.change(await screen.findByRole('textbox', { name: 'Nickname' }), { target: { value } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
}

it('gives an athlete a nickname on every coach screen, keeps the real name beside it, and takes it back', async () => {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/coach/athlete/amir'] })} />)
  const rail = within(await screen.findByRole('navigation', { name: 'Coach sections' }, { timeout: 25000 }))
  await screen.findByRole('heading', { level: 1, name: 'Amir' }, { timeout: 25000 })

  await nickname('Add nickname', '  Turbo ')
  expect(await screen.findByRole('heading', { level: 1, name: 'Turbo' })).toBeTruthy()
  expect(rail.getByRole('link', { name: /Turbo/ })).toBeTruthy()
  expect(screen.getByText(/^Amir ·/)).toBeTruthy()
  // What the athlete sees, and files made for them, keep the real name.
  expect(personName('amir')).toBe('Amir')
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Change nickname' })))

  await nickname('Change nickname', ' ')
  expect(await screen.findByRole('heading', { level: 1, name: 'Amir' })).toBeTruthy()
  expect(useLaree.getState().data.settings['coach']?.nicknames).toEqual({})
})
