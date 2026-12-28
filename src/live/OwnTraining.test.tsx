import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'

const rows = vi.hoisted(() => [] as unknown[])
const refreshAccount = vi.hoisted(() => vi.fn<() => Promise<void>>(async () => undefined))
vi.mock('./session.ts', () => ({
  refreshAccount,
  syncNow: async () => undefined,
  pendingWrites: () => 0,
  supabase: () => ({
    from: () => ({
      insert: async (row: unknown) => {
        rows.push(row)
        return { error: null }
      },
    }),
  }),
}))

import { CONSENT_VERSION } from './account.ts'
import type { Account } from './account.ts'
import { OwnTraining } from './OwnTraining.tsx'
import { useSyncStatus } from './sync/syncStatus.ts'

afterEach(() => {
  cleanup()
  rows.length = 0
})

it('starts a coach’s own training only after they agree to Laree keeping health data', async () => {
  render(
    <MemoryRouter>
      <OwnTraining account={{ uid: 'me' } as Account} />
    </MemoryRouter>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Start logging' }))
  expect(await screen.findByText(/needs this agreement/)).toBeTruthy()
  expect(rows).toEqual([])

  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button', { name: 'Start logging' }))
  await waitFor(() => expect(refreshAccount).toHaveBeenCalled())
  expect(rows).toEqual([{ user_id: 'me', purpose: 'health_data', granted: true, text_version: CONSENT_VERSION }])
})

it('takes the agreement back once, and only when nothing can be waiting', async () => {
  vi.stubGlobal('confirm', () => true)
  render(
    <MemoryRouter>
      <OwnTraining account={{ uid: 'me', trains: true } as Account} />
    </MemoryRouter>,
  )
  const button = screen.getByRole('button', { name: 'Stop logging my training' })
  fireEvent.click(button)
  expect(await screen.findByText(/have not been sent yet/)).toBeTruthy()
  expect(rows).toEqual([])

  useSyncStatus.setState({ ready: true })
  refreshAccount.mockClear()
  fireEvent.click(button)
  fireEvent.click(button)
  await waitFor(() => expect(refreshAccount).toHaveBeenCalled())
  expect(rows).toEqual([{ user_id: 'me', purpose: 'health_data', granted: false, text_version: CONSENT_VERSION }])
  vi.unstubAllGlobals()
})
