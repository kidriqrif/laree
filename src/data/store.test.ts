import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useViewer } from '../app/viewer.ts'
import type { Activity } from '../domain/types.ts'
import { resetStorageStatus, STORE_KEY } from './persist.ts'
import { freshData } from './freshData.ts'
import { useLaree } from './store.ts'

beforeEach(() => {
  localStorage.clear()
  resetStorageStatus()
  useLaree.getState().reset()
})

const workout = () => useLaree.getState().data.planned.find((w) => w.athleteId === 'amir')!

describe('actions', () => {
  it('moves a workout and undoes the move', () => {
    const w = workout()
    useLaree.getState().moveWorkout(w.id, w.day + 1)
    expect(useLaree.getState().data.planned.find((p) => p.id === w.id)?.day).toBe(w.day + 1)
    useLaree.getState().undo()
    const back = useLaree.getState().data.planned.find((p) => p.id === w.id)
    expect(back?.day).toBe(w.day)
    expect(back?.order).toBe(w.order)
    expect(useLaree.getState().undoStack).toHaveLength(0)
  })

  it('edits a workout, saves a template and a check-in', () => {
    const w = workout()
    useLaree.getState().applyPlanChanges([{ kind: 'update', id: w.id, patch: { title: 'Easy spin' } }], 'Edited')
    expect(useLaree.getState().data.planned.find((p) => p.id === w.id)?.title).toBe('Easy spin')
    const t = useLaree.getState().data.templates[0]!
    useLaree.getState().saveTemplate({ ...t, name: 'Renamed' })
    expect(useLaree.getState().data.templates.find((x) => x.id === t.id)?.name).toBe('Renamed')
    const ci = { id: 'ci-x', athleteId: 'amir' as const, day: 100, sleepHours: 7, soreness: 2, mood: 4 }
    useLaree.getState().saveCheckIn(ci)
    useLaree.getState().saveCheckIn({ ...ci, id: 'ci-y', mood: 5 })
    expect(useLaree.getState().data.checkIns.filter((c) => c.day === 100 && c.athleteId === 'amir')).toHaveLength(1)
  })

  it('logs an activity', () => {
    const a = useLaree.getState().data.activities[0]!
    const copy: Activity = { ...a, id: 'new-act' }
    useLaree.getState().logActivity(copy)
    expect(useLaree.getState().data.activities.some((x) => x.id === 'new-act')).toBe(true)
  })

  it('makes a change and all that follows from it in one update, which is one save', () => {
    const w = workout()
    const { logActivity, moveWorkout, undo, resettle, data } = useLaree.getState()
    const actions = [
      () => logActivity({ ...data.activities[0]!, id: 'new-act' }),
      () => moveWorkout(w.id, w.day + 1),
      () => undo(),
      () => resettle(['amir', 'danial', 'irfan']),
    ]
    for (const run of actions) {
      let updates = 0
      const stop = useLaree.subscribe(() => updates++)
      run()
      stop()
      expect(updates).toBe(1)
    }
  })

  it('keeps what was just logged when the rules fail on an older record', () => {
    const day = workout().day
    const { summary: _missing, ...broken } = { ...useLaree.getState().data.activities[0]!, id: 'broken', athleteId: 'amir', day }
    useLaree.setState((s) => ({ data: { ...s.data, activities: [...s.data.activities, broken as Activity] } }))
    const run: Activity = { ...useLaree.getState().data.activities[0]!, id: 'new-act', athleteId: 'amir', day }
    expect(() => useLaree.getState().logActivity(run)).toThrow('undefined')
    expect(useLaree.getState().data.activities.some((a) => a.id === 'new-act')).toBe(true)
  })

  it('leaves the activities a change does not touch as they are', () => {
    const before = useLaree.getState().data.activities
    useLaree.getState().resettle(['amir', 'danial', 'irfan'])
    expect(useLaree.getState().data.activities.every((a, i) => a === before[i])).toBe(true)
  })

  it('works out loads again from the day a new threshold starts, and not before', () => {
    const rides = () => useLaree.getState().data.activities.filter((a) => a.athleteId === 'amir' && a.load.method === 'power')
    const before = new Map(rides().map((a) => [a.id, a.load.load]))
    useLaree.getState().changeThreshold('amir', 'ftp', 400, 90)
    expect(rides().some((a) => a.day >= 90)).toBe(true)
    const same = (a: Activity) => a.load.load === before.get(a.id)
    const lower = (a: Activity) => a.load.load < before.get(a.id)!
    expect(rides().every((a) => (a.day < 90 ? same(a) : lower(a)))).toBe(true)
  })

  it('acknowledges and resolves a flag', () => {
    const flags = () => Object.values(useLaree.getState().data.flagsState).flatMap((s) => s.flags)
    const rec = flags().find((f) => f.status === 'open')
    expect(rec).toBeDefined()
    const id = rec!.athleteId as 'amir'
    useLaree.getState().acknowledgeFlag(rec!.id, id)
    expect(flags().find((f) => f.id === rec!.id)?.status).toBe('acknowledged')
    useLaree.getState().resolveFlag(rec!.id, id, 'Talked it through.')
    const f = flags().find((x) => x.id === rec!.id)
    expect(f?.status).toBe('resolved')
    expect(f?.notes.at(-1)?.text).toBe('Talked it through.')
  })

  it('sends kudos, keeps threshold history, sets consent per layer', () => {
    const before = useLaree.getState().data.kudos.length
    useLaree.getState().sendKudos({ athleteId: 'danial', message: ' Nice ' })
    expect(useLaree.getState().data.kudos).toHaveLength(before + 1)
    expect(useLaree.getState().data.kudos.at(-1)?.message).toBe('Nice')

    const n = useLaree.getState().data.thresholds.filter((t) => t.athleteId === 'amir' && t.kind === 'ftp').length
    useLaree.getState().changeThreshold('amir', 'ftp', 260, 90)
    const rows = useLaree.getState().data.thresholds.filter((t) => t.athleteId === 'amir' && t.kind === 'ftp')
    expect(rows).toHaveLength(n + 1)
    expect(rows.some((r) => r.value === 245)).toBe(true)

    useViewer.getState().viewAs('coach')
    useLaree.getState().setAiConsent('coach', true)
    expect(useLaree.getState().data.settings.coach!.aiConsent).toBe(true)
    expect(useLaree.getState().data.settings.amir!.aiConsent).toBe(false)
    useLaree.getState().setSettings('amir', { theme: 'dark' })
    expect(useLaree.getState().data.settings.amir!.theme).toBe('dark')
  })
})

describe('persistence', () => {
  it('saves under laree:v1 with a version', () => {
    useLaree.getState().setPref('rosterSort', 'name')
    const saved = JSON.parse(localStorage.getItem(STORE_KEY)!)
    expect(saved.version).toBe(4)
    expect(saved.state.data.prefs.rosterSort).toBe('name')
    expect(saved.state.anchor).toBe(useLaree.getState().anchor)
  })

  it('rehydrates a saved copy', async () => {
    useLaree.getState().setPref('rosterSort', 'name')
    useLaree.getState().setAiConsent('amir', true)
    const raw = localStorage.getItem(STORE_KEY)!
    useLaree.setState({ data: freshData() })
    localStorage.setItem(STORE_KEY, raw)
    await useLaree.persist.rehydrate()
    expect(useLaree.getState().data.prefs['rosterSort']).toBe('name')
    expect(useLaree.getState().data.settings.amir!.aiConsent).toBe(true)
  })

  it('starts a demo saved before its athletes became runners afresh', async () => {
    const fresh = freshData()
    const { settings: _s, drafts: _d, prefs: _p, ...rest } = fresh
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          ...rest,
          anchorEpochDay: useLaree.getState().anchor,
          settings: { theme: 'dark', aiConsent: true },
          thresholds: fresh.thresholds.map(({ athleteId, kind, value }) => ({ athleteId, kind, value })),
        },
      }),
    )
    await useLaree.persist.rehydrate()
    expect(useLaree.getState().unreadable).toBe(false)
    expect(useLaree.getState().data.settings.coach!.theme).toBe('light')
    expect(useLaree.getState().data.races.every((r) => r.sport === 'run')).toBe(true)
  })

  it('flags unreadable saved data', async () => {
    localStorage.setItem(STORE_KEY, JSON.stringify({ version: 1, state: { data: { planned: 3 }, anchor: 1 } }))
    await useLaree.persist.rehydrate()
    expect(useLaree.getState().unreadable).toBe(true)
  })

  it('starts fresh when the saved copy is from another week', async () => {
    useLaree.getState().setPref('rosterSort', 'name')
    const saved = JSON.parse(localStorage.getItem(STORE_KEY)!)
    saved.state.anchor -= 7
    localStorage.setItem(STORE_KEY, JSON.stringify(saved))
    useLaree.setState({ data: freshData() })
    await useLaree.persist.rehydrate()
    expect(useLaree.getState().data.prefs['rosterSort']).toBeUndefined()
  })

  it('keeps working in memory and raises the flag when storage throws', () => {
    const real = localStorage
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      removeItem: () => {},
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError')
      },
    })
    try {
      useLaree.getState().setPref('a', 1)
      expect(useLaree.getState().storageFailed).toBe(true)
      expect(useLaree.getState().data.prefs['a']).toBe(1)
    } finally {
      vi.stubGlobal('localStorage', real)
    }
    useLaree.getState().setPref('b', 2)
    expect(useLaree.getState().storageFailed).toBe(false)
  })
})

describe('reset', () => {
  it('restores the seed exactly and sends the viewer to the role picker', () => {
    const w = workout()
    useLaree.getState().moveWorkout(w.id, w.day + 2)
    useLaree.getState().sendKudos({ athleteId: 'amir' })
    useLaree.getState().setAiConsent('coach', true)
    useViewer.getState().viewAs('danial')
    useLaree.getState().reset()
    expect(useLaree.getState().data).toEqual(freshData())
    expect(useLaree.getState().undoStack).toEqual([])
    expect(useViewer.getState().chosen).toBe(false)
  })
})

/** A stand-in for browser storage that reads fine and, when asked, refuses every write. */
function stubStore(seed: Record<string, string>, full: boolean) {
  const map = new Map(Object.entries(seed))
  return {
    getItem: (k: string) => map.get(k) ?? null,
    removeItem: (k: string) => {
      map.delete(k)
    },
    setItem: (k: string, v: string) => {
      if (full) throw new DOMException('full', 'QuotaExceededError')
      map.set(k, v)
    },
  }
}

/** A stand-in for storage the browser blocks outright: every read and write throws. */
function blockedStore() {
  const refuse = () => {
    throw new DOMException('blocked', 'SecurityError')
  }
  return { getItem: refuse, setItem: refuse, removeItem: refuse }
}

/** A full page load: fresh copies of the store and its modules, reading only what storage holds. */
async function freshPageLoad() {
  vi.resetModules()
  return (await import('./store.ts')).useLaree
}

describe('AI withdrawal that could not be saved', () => {
  const consent = (id: 'amir' | 'danial' | 'coach') => useLaree.getState().data.settings[id]!.aiConsent
  const asAthlete = () => useViewer.setState({ role: 'athlete', athleteId: 'amir' })
  const asCoach = () => useViewer.setState({ role: 'coach' })

  afterEach(() => {
    vi.unstubAllGlobals()
    sessionStorage.clear()
  })

  it('keeps the warning up when a later coach turn-on succeeds in the same session', () => {
    asAthlete()
    useLaree.getState().setAiConsent('amir', true)
    vi.stubGlobal('localStorage', stubStore({}, true))
    vi.stubGlobal('sessionStorage', stubStore({}, true))
    asCoach()
    useLaree.getState().setAiConsent('amir', false)
    expect(useLaree.getState().aiUnsavedOwners).not.toEqual([])
    useLaree.getState().setAiConsent('coach', true)
    expect(useLaree.getState().aiUnsavedOwners).toEqual(['amir'])
  })

  it('keeps the warning up when another owner withdraws and that note saves', () => {
    asAthlete()
    useLaree.getState().setAiConsent('amir', true)
    useLaree.getState().setAiConsent('danial', true)
    vi.stubGlobal('localStorage', stubStore({}, true))
    vi.stubGlobal('sessionStorage', stubStore({}, true))
    asCoach()
    useLaree.getState().setAiConsent('amir', false)
    expect(useLaree.getState().aiUnsavedOwners).not.toEqual([])
    vi.stubGlobal('sessionStorage', stubStore({}, false))
    useLaree.getState().setAiConsent('danial', false)
    expect(useLaree.getState().aiUnsavedOwners).not.toEqual([])
  })

  it('clears the warning once the main save works again', () => {
    asAthlete()
    useLaree.getState().setAiConsent('amir', true)
    vi.stubGlobal('localStorage', stubStore({}, true))
    vi.stubGlobal('sessionStorage', stubStore({}, true))
    useLaree.getState().setAiConsent('amir', false)
    expect(useLaree.getState().aiUnsavedOwners).not.toEqual([])
    vi.unstubAllGlobals()
    useLaree.getState().setAiConsent('amir', false)
    expect(useLaree.getState().aiUnsavedOwners).toEqual([])
  })

  it('stays off after a reload when only the session note could be saved, and still warns', async () => {
    asAthlete()
    useLaree.getState().setAiConsent('amir', true)
    const raw = localStorage.getItem(STORE_KEY)!
    vi.stubGlobal('localStorage', stubStore({ [STORE_KEY]: raw }, true))
    useLaree.getState().setAiConsent('amir', false)
    // The session note ends with the browser, so the warning stays for that owner.
    expect(useLaree.getState().aiUnsavedOwners).toEqual(['amir'])
    expect(sessionStorage.getItem('laree:ai-withdrawn')).toContain('amir')
    // A fresh load starts with no warning; loading must bring it back from the session note.
    useLaree.setState({ aiUnsavedOwners: [] })
    await useLaree.persist.rehydrate()
    expect(consent('amir')).toBe(false)
    expect(useLaree.getState().aiUnsavedOwners).toEqual(['amir'])
  })

  it('on a full page load, a session-only withdrawal keeps AI off and brings the warning back', async () => {
    asAthlete()
    useLaree.getState().setAiConsent('amir', true)
    const raw = localStorage.getItem(STORE_KEY)!
    vi.stubGlobal('localStorage', stubStore({ [STORE_KEY]: raw }, true))
    useLaree.getState().setAiConsent('amir', false)
    expect(sessionStorage.getItem('laree:ai-withdrawn')).toContain('amir')
    // New copies of the modules, so nothing from this page's memory survives: only storage does.
    const page = await freshPageLoad()
    expect(page.persist.hasHydrated()).toBe(true)
    expect(JSON.parse(raw).state.data.settings.amir!.aiConsent).toBe(true)
    expect(page.getState().data.settings.amir!.aiConsent).toBe(false)
    expect(page.getState().aiUnsavedOwners).toEqual(['amir'])
  })

  it('on a full page load with storage blocked, AI starts off: the earlier choice cannot be read', async () => {
    asAthlete()
    useLaree.getState().setAiConsent('amir', true)
    vi.stubGlobal('localStorage', blockedStore())
    vi.stubGlobal('sessionStorage', blockedStore())
    useLaree.getState().setAiConsent('amir', false)
    expect(useLaree.getState().aiUnsavedOwners).toEqual(['amir'])
    const page = await freshPageLoad()
    expect(page.getState().data.settings.amir!.aiConsent).toBe(false)
  })

  it('does not warn after a reload when the withdrawal note lasts in localStorage', async () => {
    asAthlete()
    useLaree.getState().setAiConsent('amir', true)
    const saved = localStorage.getItem(STORE_KEY)!
    // The main save still says on, but a lasting note says off.
    vi.stubGlobal('localStorage', stubStore({ [STORE_KEY]: saved, 'laree:ai-withdrawn': JSON.stringify(['amir']) }, false))
    useLaree.setState({ aiUnsavedOwners: [] })
    await useLaree.persist.rehydrate()
    expect(consent('amir')).toBe(false)
    expect(useLaree.getState().aiUnsavedOwners).toEqual([])
  })
})
