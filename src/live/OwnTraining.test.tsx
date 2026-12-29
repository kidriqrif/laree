import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'

const rows = vi.hoisted(() => [] as unknown[])
const refreshAccount = vi.hoisted(() => vi.fn<() => Promise<void>>(async () => undefined))
const device = vi.hoisted(() => ({ pending: 0, files: [] as string[], answered: async () => true, send: async () => {} }))
vi.mock('./files.ts', () => ({ sendWaitingFiles: () => device.send(), waitingFileNames: async () => device.files }))
vi.mock('./aiConsent.ts', () => ({ aiConsentRecorded: () => device.answered() }))
vi.mock('./session.ts', () => ({
  refreshAccount,
  syncNow: async () => undefined,
  pendingWrites: () => device.pending,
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
  Object.assign(device, { pending: 0, files: [], answered: async () => true, send: async () => {} })
  vi.useRealTimers()
  useSyncStatus.setState({ ready: false })
  vi.unstubAllGlobals()
})

const openTraining = () =>
  render(
    <MemoryRouter>
      <OwnTraining account={{ uid: 'me', trains: true } as Account} />
    </MemoryRouter>,
  )
const stop = () => fireEvent.click(screen.getByRole('button', { name: 'Stop logging my training' }))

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
  openTraining()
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
})

it('counts a session logged while the AI answer was on its way', async () => {
  vi.stubGlobal('confirm', () => true)
  useSyncStatus.setState({ ready: true })
  device.answered = async () => {
    device.pending = 1
    return true
  }
  openTraining()
  stop()
  expect(await screen.findByText(/have not been sent yet/)).toBeTruthy()
  expect(rows).toEqual([])
})

it('asks again when an original file is only on this device', async () => {
  const confirm = vi.fn<(text: string) => boolean>().mockReturnValueOnce(true).mockReturnValueOnce(false).mockReturnValue(true)
  vi.stubGlobal('confirm', confirm)
  useSyncStatus.setState({ ready: true })
  device.files = ['a.fit']
  openTraining()
  stop()
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2))
  expect(confirm).toHaveBeenLastCalledWith(expect.stringMatching(/keep your own copies/))
  await waitFor(() => expect(screen.getByRole('button').hasAttribute('disabled')).toBe(false))
  expect(rows).toEqual([])
  stop()
  await waitFor(() => expect(rows).toHaveLength(1))
})

it('does not let an upload that never ends hold up the withdrawal', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('confirm', () => true)
  useSyncStatus.setState({ ready: true })
  device.files = ['a.fit']
  device.send = () => new Promise(() => {})
  openTraining()
  stop()
  await vi.advanceTimersByTimeAsync(14_000)
  expect(rows).toEqual([])
  await vi.advanceTimersByTimeAsync(2_000)
  expect(rows).toHaveLength(1)
})

it('does not stop for someone who left the page meanwhile', async () => {
  vi.stubGlobal('confirm', () => true)
  useSyncStatus.setState({ ready: true })
  let answer: (recorded: boolean) => void = () => undefined
  device.answered = () => new Promise((done) => (answer = done))
  openTraining()
  stop()
  cleanup()
  answer(true)
  await new Promise((done) => setTimeout(done, 20))
  expect(rows).toEqual([])
})
