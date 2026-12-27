/**
 * The live app's copy of the account's data, kept in IndexedDB. localStorage holds about 5 million
 * characters, which a coach's team outgrows within a year. The demo stays in localStorage.
 */
import { createStore, del, get, set } from 'idb-keyval'
import type { PersistStorage, StorageValue } from 'zustand/middleware'
import { setFailed } from './persist.ts'

let db: ReturnType<typeof createStore> | undefined
const copies = () => (db ??= createStore('laree-live', 'copy'))

/** Nothing is written before the saved copy was read: an empty start must not replace it. */
let read = false
/** The newest state not written yet. A state that a newer one replaced is never written. */
let due: { name: string; value: unknown } | null = null
let writing: Promise<void> | null = null

/** Earlier versions kept the copy in localStorage. */
function oldCopy(name: string): string | null {
  try {
    return localStorage.getItem(name)
  } catch {
    return null
  }
}

function dropOldCopy(name: string): void {
  try {
    localStorage.removeItem(name)
  } catch {
    // Storage is blocked, so there is none.
  }
}

async function write(): Promise<void> {
  while (due) {
    const { name, value } = due
    due = null
    try {
      await set(name, JSON.stringify(value), copies())
      dropOldCopy(name)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  writing = null
}

/** Resolves once every change made so far is on the device, or has failed to get there. */
export const deviceCopySaved = (): Promise<void> => writing ?? Promise.resolve()

/** Remove the copy (on sign-out). Rejects when it could not be removed. */
export async function clearDeviceCopy(name: string): Promise<void> {
  due = null
  await writing
  dropOldCopy(name)
  await del(name, copies())
}

export function createDeviceStorage<S>(): PersistStorage<S> {
  return {
    getItem: async (name) => {
      try {
        const text = (await get<string>(name, copies())) ?? oldCopy(name)
        return text ? (JSON.parse(text) as StorageValue<S>) : null
      } catch {
        // Unreadable: the next sync brings everything again.
        setFailed(true)
        return null
      } finally {
        read = true
      }
    },
    setItem: (name, value) => {
      if (!read) return
      due = { name, value }
      writing ??= Promise.resolve().then(write)
    },
    removeItem: clearDeviceCopy,
  }
}
