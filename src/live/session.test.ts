import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Activity } from '../domain/types.ts'

vi.mock('../app/mode.ts', () => ({ isLive: true, SUPABASE_URL: 'https://laree.test', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' }))
// One queue on the "device", as IndexedDB keeps it. happy-dom has none.
vi.mock('./sync/idbOutbox.ts', async () => {
  const { memoryOutboxStore } = await import('./sync/outbox.ts')
  const queues = new Map<string, ReturnType<typeof memoryOutboxStore>>()
  return { idbOutboxStore: (uid: string) => queues.get(uid) ?? queues.set(uid, memoryOutboxStore()).get(uid) }
})

const T0 = Date.UTC(2026, 10, 11, 2)
const ME = '00000000-0000-4000-a000-0000000000a1'
const OTHER = '00000000-0000-4000-a000-0000000000b2'
const profileOf = (id: string) => ({
  id, role: 'athlete', plan: 'free', display_name: 'Someone', focus: '', sports: ['run'],
  weight_kg: null, baselines: null, onboarded_at: '2026-11-01T00:00:00Z',
})
/** A sign-in. Its token names the account, as a real one does. */
const sessionOf = (id: string, expiresAt = Date.now() / 1000 + 3600) => ({
  access_token: id, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: expiresAt, user: { id, email: `${id}@example.com` },
})

/** The API as this app meets it: unreachable while offline, and 401 for anyone who is not signed in. */
const api = { online: false, failing: false, clockAheadS: 0, renewals: 0, tables: new Map<string, Map<string, Record<string, unknown>>>() }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const answer = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  if (!api.online) throw new TypeError('Failed to fetch')
  const { pathname } = new URL(input instanceof Request ? input.url : input)
  if (pathname === '/auth/v1/token') {
    api.renewals++
    return json(sessionOf(ME, Date.now() / 1000 - api.clockAheadS + 3600))
  }
  if (pathname === '/auth/v1/verify') return json(sessionOf(OTHER))
  const uid = new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '') ?? ''
  if (uid !== ME && uid !== OTHER) return json({ code: '42501', message: 'permission denied for table activities' }, 401)
  const table = pathname.split('/').at(-1) ?? ''
  if (table === 'server_now') return json(new Date().toISOString())
  if (table === 'profiles') return api.failing ? json({ message: 'try later' }, 500) : json(profileOf(uid))
  const rows = api.tables.get(table) ?? new Map<string, Record<string, unknown>>()
  api.tables.set(table, rows)
  if (init?.method === 'POST' && !pathname.includes('/rpc/')) {
    for (const row of [JSON.parse(String(init.body))].flat()) rows.set(row.id, { ...row, updated_at: new Date().toISOString() })
    return new Response(null, { status: 201 })
  }
  return json([...rows.values()].filter((row) => row.athlete_id === uid))
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ now: T0 })
  vi.stubGlobal('fetch', answer)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  Object.assign(api, { online: false, failing: false, clockAheadS: 0, renewals: 0 })
  api.tables.clear()
  // A device used before: signed in, its account cached, and the one-hour token long expired.
  const profile = profileOf(ME)
  localStorage.setItem('laree:auth', JSON.stringify(sessionOf(ME, T0 / 1000 - 7200)))
  localStorage.setItem('laree:live:owner', ME)
  localStorage.setItem('laree:live:account', JSON.stringify({ uid: ME, email: '', profile, athletes: [profile], coach: null, links: [] }))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

/** Open the app as main.tsx does, and log a run. */
async function openAndLog() {
  const { openFromCache, useAccount } = await import('./account.ts')
  const { emptyLiveData, useLaree } = await import('../data/store.ts')
  const { today } = await import('../domain/time.ts')
  const session = await import('./session.ts')
  // A live build starts empty; this test build starts on the demo's seed.
  useLaree.setState({ data: emptyLiveData() })
  openFromCache()
  session.boot()
  const run: Activity = {
    id: 'run-1', athleteId: ME, day: today(), startMinute: 420, sport: 'run', title: 'Run', source: 'manual',
    summary: { durationS: 2400, movingTimeS: 2400 }, load: { load: 30, method: 'duration', confidence: 'low', intensity: null },
  }
  useLaree.getState().logActivity(run)
  return { ...session, status: () => useAccount.getState().status, logged: () => useLaree.getState().data.activities.map((a) => a.id) }
}

it('opens offline after the sign-in has expired, and sends what was logged once back online', async () => {
  const { status, logged } = await openAndLog()

  // The auth client tries to renew the sign-in for about half a minute, then reports no session.
  await vi.advanceTimersByTimeAsync(45_000)
  expect(status()).toBe('ready')
  expect(logged()).toEqual(['run-1'])

  // Back online within the minute the client then waits before it tries again: until it has, every
  // request goes out signed out and is refused. That must not cost the person their session.
  api.online = true
  globalThis.dispatchEvent(new Event('online'))
  await vi.advanceTimersByTimeAsync(5 * 60_000)
  expect(api.tables.get('activities')?.has('run-1')).toBe(true)
  expect(logged()).toEqual(['run-1'])
  expect(status()).toBe('ready')
})

it('does not start over at every renewal when the device clock is two hours fast', async () => {
  // Every sign-in then looks expired as soon as it arrives, so each request renews it.
  Object.assign(api, { online: true, clockAheadS: 7200 })
  await openAndLog()
  await vi.advanceTimersByTimeAsync(5_000)
  const settled = api.renewals
  await vi.advanceTimersByTimeAsync(5_000)
  expect(api.renewals).toBe(settled)
  expect(api.tables.get('activities')?.has('run-1')).toBe(true)
})

it('loads the account again at the hourly renewal, when the first load failed', async () => {
  api.online = true
  localStorage.setItem('laree:auth', JSON.stringify(sessionOf(ME, T0 / 1000 + 3600)))
  localStorage.removeItem('laree:live:account')
  api.failing = true
  const { status } = await openAndLog()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(status()).toBe('error')
  api.failing = false
  await vi.advanceTimersByTimeAsync(61 * 60_000)
  expect(api.renewals).toBeGreaterThan(0)
  expect(status()).toBe('ready')
})

it('keeps the app open when a renewal fails and the account could not be saved on the device', async () => {
  api.online = true
  localStorage.setItem('laree:auth', JSON.stringify(sessionOf(ME, T0 / 1000 + 3600)))
  const { status } = await openAndLog()
  await vi.advanceTimersByTimeAsync(5_000)
  expect(status()).toBe('ready')
  localStorage.removeItem('laree:live:account')
  api.failing = true
  await vi.advanceTimersByTimeAsync(61 * 60_000)
  expect(api.renewals).toBeGreaterThan(0)
  expect(status()).toBe('ready')
})

it('does not take another account signing in for the deletion of everything', async () => {
  api.online = true
  const { logged, verifyCode } = await openAndLog()
  await vi.advanceTimersByTimeAsync(5_000)
  expect(api.tables.get('activities')?.has('run-1')).toBe(true)

  await verifyCode('other@example.com', '123456')
  await vi.advanceTimersByTimeAsync(5_000)
  expect(logged()).toEqual([])
  expect(api.tables.get('activities')?.get('run-1')?.deleted_at).toBeNull()
  const { idbOutboxStore } = await import('./sync/idbOutbox.ts')
  expect(await idbOutboxStore(ME).load()).toEqual([])
})
