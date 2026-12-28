import { beforeEach, expect, it, vi } from 'vitest'

// happy-dom has no IndexedDB: a map that answers when the test lets it.
const idb = vi.hoisted(() => ({ rows: new Map<string, string>(), full: false, broken: false, gate: Promise.resolve() }))
vi.mock('idb-keyval', () => ({
  createStore: () => null,
  get: async (key: string) => {
    await idb.gate
    if (idb.broken) throw new DOMException('Connection lost', 'UnknownError')
    return idb.rows.get(key)
  },
  set: async (key: string, value: string) => {
    await idb.gate
    if (idb.full) throw new DOMException('full', 'QuotaExceededError')
    idb.rows.set(key, value)
  },
  del: async (key: string) => void idb.rows.delete(key),
}))

const KEY = 'laree:live:v1'
const value = (n: number) => ({ state: { n }, version: 3 })

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  idb.rows.clear()
  Object.assign(idb, { full: false, broken: false, gate: Promise.resolve() })
})

it('moves the copy an earlier version kept in localStorage, and removes it once it is safe', async () => {
  const { createDeviceStorage, deviceCopySaved } = await import('./deviceCopy.ts')
  localStorage.setItem(KEY, JSON.stringify(value(1)))
  const storage = createDeviceStorage<{ n: number }>()
  expect(await storage.getItem(KEY)).toEqual(value(1))
  idb.full = true
  storage.setItem(KEY, value(2))
  await deviceCopySaved()
  expect(localStorage.getItem(KEY)).not.toBeNull()
  idb.full = false
  storage.setItem(KEY, value(3))
  await deviceCopySaved()
  expect(localStorage.getItem(KEY)).toBeNull()
  expect(await storage.getItem(KEY)).toEqual(value(3))
})

it('writes nothing before the copy was read, and always ends on the newest state', async () => {
  const { createDeviceStorage, deviceCopySaved } = await import('./deviceCopy.ts')
  idb.rows.set(KEY, JSON.stringify(value(1)))
  const storage = createDeviceStorage<{ n: number }>()
  storage.setItem(KEY, value(0))
  await deviceCopySaved()
  expect(await storage.getItem(KEY)).toEqual(value(1))
  for (const n of [2, 3, 4]) storage.setItem(KEY, value(n))
  await Promise.resolve()
  storage.setItem(KEY, value(5))
  await deviceCopySaved()
  expect(await storage.getItem(KEY)).toEqual(value(5))
})

it('keeps a copy it could not read, and gives up on a read that never answers', async () => {
  vi.useFakeTimers()
  try {
    for (const failure of [{ broken: true }, { gate: new Promise<void>(() => undefined) }]) {
      vi.resetModules()
      const { createDeviceStorage, deviceCopySaved } = await import('./deviceCopy.ts')
      idb.rows.set(KEY, JSON.stringify(value(1)))
      Object.assign(idb, { broken: false, gate: Promise.resolve() }, failure)
      const storage = createDeviceStorage<{ n: number }>()
      const got = storage.getItem(KEY)
      await vi.advanceTimersByTimeAsync(5000)
      expect(await got).toBeNull()
      storage.setItem(KEY, value(0))
      await deviceCopySaved()
      expect(idb.rows.get(KEY)).toBe(JSON.stringify(value(1)))
    }
  } finally {
    vi.useRealTimers()
  }
})

it('leaves nothing behind after a sign-out, also when a write was on its way', async () => {
  const { clearDeviceCopy, createDeviceStorage, deviceCopySaved } = await import('./deviceCopy.ts')
  const storage = createDeviceStorage<{ n: number }>()
  await storage.getItem(KEY)
  let open: () => void = () => undefined
  idb.gate = new Promise((resolve) => (open = resolve))
  storage.setItem(KEY, value(1))
  await Promise.resolve()
  storage.setItem(KEY, value(2))
  const cleared = clearDeviceCopy(KEY)
  open()
  await cleared
  await deviceCopySaved()
  expect(idb.rows.size).toBe(0)
})
