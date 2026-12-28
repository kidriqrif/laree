import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const KEY = 'BAECAw'
const fake = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  email: true,
  saved: [] as Record<string, unknown>[],
  devices: [] as Record<string, unknown>[],
}))

vi.mock('./session.ts', () => ({
  supabase: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: fake.row, error: null }) }) }),
      upsert: async (row: Record<string, unknown>) => {
        fake.saved.push(row)
        return { error: null }
      },
    }),
    rpc: async (_name: string, device: Record<string, unknown>) => {
      fake.devices.push(device)
      return { error: null }
    },
    functions: { invoke: async () => ({ data: { ok: true, key: KEY, email: fake.email }, error: null }) },
  }),
}))

import { useAccount } from './account.ts'
import type { Account } from './account.ts'
import RemindersPanel from './RemindersPanel.tsx'
import { EMAIL_OFF, PUSH_BLOCKED, PUSH_UNSUPPORTED, refreshReminders } from './reminders.ts'

/** A browser with push: one subscription at most, under the key it was made with. */
function installPush(permission: string, key: string | null) {
  const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer
  const browser = { sub: null as unknown, made: 0, dropped: 0 }
  const make = (k: string) => ({
    endpoint: `https://fcm.googleapis.com/${browser.made}`,
    options: { applicationServerKey: bytes(k) },
    getKey: () => bytes('AQID'),
    unsubscribe: async () => {
      browser.sub = null
      browser.dropped++
    },
  })
  if (key) browser.sub = make(key)
  const pushManager = {
    getSubscription: async () => browser.sub,
    subscribe: async (o: { applicationServerKey: string }) => {
      browser.made++
      return (browser.sub = make(o.applicationServerKey))
    },
  }
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', { requestPermission: async () => permission })
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ pushManager }) } })
  return browser
}

const row = (push: boolean, email: boolean) => ({ push, email, send_at: '07:00:00', time_zone: 'Asia/Tokyo' })
const pick = async (name: string) => {
  const option = await screen.findByRole('radio', { name })
  await waitFor(() => expect(option.hasAttribute('disabled')).toBe(false))
  fireEvent.click(option)
  await screen.findByText(/^Saved\.$|not available yet|cannot show|are blocked/)
}

beforeEach(() => {
  Object.assign(fake, { row: null, email: true, saved: [], devices: [] })
  useAccount.setState({ status: 'ready', account: { uid: 'me' } as Account })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

it('turns on both, and registers this device', async () => {
  const browser = installPush('granted', null)
  render(<RemindersPanel />)
  await pick('Both')
  expect(fake.saved.at(-1)).toMatchObject({ user_id: 'me', push: true, email: true, send_at: '07:00' })
  expect(fake.devices).toEqual([{ endpoint: 'https://fcm.googleapis.com/1', p256dh: 'AQID', auth: 'AQID' }])
  expect(browser.made).toBe(1)
  expect(screen.queryByText('Notifications are off on this device.')).toBeNull()
})

it('takes email without asking for notifications', async () => {
  render(<RemindersPanel />)
  await pick('Email')
  expect(fake.saved.at(-1)).toMatchObject({ push: false, email: true })
  expect(fake.devices).toEqual([])
})

it('saves nothing when notifications are blocked or missing, or email is not set up, and says so', async () => {
  render(<RemindersPanel />)
  await pick('Notification')
  expect(screen.getByText(PUSH_UNSUPPORTED)).toBeTruthy()
  cleanup()
  installPush('denied', null)
  render(<RemindersPanel />)
  await pick('Notification')
  expect(screen.getByText(PUSH_BLOCKED)).toBeTruthy()
  cleanup()
  fake.email = false
  render(<RemindersPanel />)
  await pick('Email')
  expect(screen.getByText(EMAIL_OFF)).toBeTruthy()
  expect(fake.saved).toEqual([])
})

it('offers to turn on a second device when push is already on', async () => {
  fake.row = row(true, false)
  const browser = installPush('granted', null)
  render(<RemindersPanel />)
  fireEvent.click(await screen.findByRole('button', { name: 'Turn on here' }))
  await waitFor(() => expect(browser.made).toBe(1))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Turn on here' })).toBeNull())
})

it('on opening: follows the device to its time zone and subscribes again under a new server key', async () => {
  fake.row = row(true, false)
  const browser = installPush('granted', 'BQYH')
  await refreshReminders('me')
  expect(fake.saved).toHaveLength(1)
  expect([browser.dropped, browser.made]).toEqual([1, 1])
  expect(fake.devices).toHaveLength(1)
  await refreshReminders('me')
  expect(browser.made).toBe(1)
})

it('on opening: drops a subscription another person left on this device', async () => {
  const browser = installPush('granted', KEY)
  await refreshReminders('me')
  expect(browser.dropped).toBe(1)
  expect(fake.saved).toEqual([])
})
