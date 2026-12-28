import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'

const boot = vi.fn<() => void>()
vi.mock('./session.ts', () => ({ boot }))

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it('shows nothing and starts no sync until the copy on the device is read', async () => {
  const { useLaree } = await import('../data/store.ts')
  let finish: () => void = () => undefined
  vi.spyOn(useLaree.persist, 'hasHydrated').mockReturnValue(false)
  vi.spyOn(useLaree.persist, 'onFinishHydration').mockImplementation((fn) => {
    finish = () => fn(useLaree.getState())
    return () => undefined
  })
  const profile = { id: 'me', role: 'athlete', plan: 'free', display_name: 'Me', focus: '', sports: ['run'], weight_kg: null, baselines: null, onboarded_at: 'x' }
  localStorage.setItem('laree:auth', JSON.stringify({ user: { id: 'me' } }))
  localStorage.setItem('laree:live:account', JSON.stringify({ uid: 'me', email: '', profile, athletes: [profile], coach: null, links: [] }))
  const { default: LiveGate } = await import('./LiveGate.tsx')
  render(
    <MemoryRouter initialEntries={['/athlete/today']}>
      <LiveGate>
        <p>Today</p>
      </LiveGate>
    </MemoryRouter>,
  )
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(screen.getByText('Opening Laree…')).toBeTruthy()
  expect(boot).not.toHaveBeenCalled()
  finish()
  expect(await screen.findByText('Today')).toBeTruthy()
  await vi.waitFor(() => expect(boot).toHaveBeenCalled())
})

it.each([
  [true, 'Mine'],
  [false, 'Team'],
])('lets a coach open the athlete side only once they log their own training (%s)', async (trains, shown) => {
  const profile = { id: 'me', role: 'coach', plan: 'free', display_name: 'Me', focus: '', sports: ['run'], weight_kg: null, baselines: null, onboarded_at: 'x' }
  localStorage.setItem('laree:auth', JSON.stringify({ user: { id: 'me' } }))
  localStorage.setItem('laree:live:account', JSON.stringify({ uid: 'me', email: '', profile, athletes: [], coach: null, trains, links: [] }))
  const { default: LiveGate } = await import('./LiveGate.tsx')
  const { openFromCache } = await import('./account.ts')
  openFromCache()
  render(
    <MemoryRouter initialEntries={['/athlete/today']}>
      <LiveGate>
        <Routes>
          <Route path="/athlete/today" element={<p>Mine</p>} />
          <Route path="/coach/overview" element={<p>Team</p>} />
        </Routes>
      </LiveGate>
    </MemoryRouter>,
  )
  expect(await screen.findByText(shown)).toBeTruthy()
})
