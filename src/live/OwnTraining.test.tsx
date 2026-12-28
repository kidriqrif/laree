import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'

const rows = vi.hoisted(() => [] as unknown[])
const refreshAccount = vi.hoisted(() => vi.fn<() => Promise<void>>(async () => undefined))
vi.mock('./session.ts', () => ({
  refreshAccount,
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

afterEach(cleanup)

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
