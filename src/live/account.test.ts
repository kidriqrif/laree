import { afterEach, describe, expect, it } from 'vitest'
import { coachLayerOffReason, setCoachLayer } from '../ai/consent.ts'
import { ATHLETES, DEMO_ATHLETES, DEMO_COACH, setRoster, TEAM } from '../app/people.ts'
import { useViewer } from '../app/viewer.ts'
import { applyAccount, coachRoom, FREE_COACH_ATHLETES, syncContext } from './account.ts'
import { canWrite } from './sync/docs.ts'
import type { Account, Profile } from './account.ts'

const person = (id: string, role: Profile['role'], plan: Profile['plan']): Profile => ({
  id,
  role,
  plan,
  display_name: id,
  focus: '',
  sports: [],
  weight_kg: null,
  baselines: null,
  onboarded_at: '2026-11-17T00:00:00Z',
})

function coachWith(plan: Profile['plan'], athletes: number): Account {
  const me = person('coach', 'coach', plan)
  const list = Array.from({ length: athletes }, (_, i) => person(`a${i}`, 'athlete', 'free'))
  return {
    uid: me.id,
    email: 'coach@example.test',
    profile: me,
    athletes: list,
    coach: null,
    links: list.map((a) => ({ coach_id: me.id, athlete_id: a.id, ai_access: true })),
  }
}

function athleteOf(coachPlan: Profile['plan']): Account {
  const me = person('a0', 'athlete', 'free')
  return {
    uid: me.id,
    email: 'a0@example.test',
    profile: me,
    athletes: [me],
    coach: person('coach', 'coach', coachPlan),
    links: [{ coach_id: 'coach', athlete_id: me.id, ai_access: true }],
  }
}

afterEach(() => {
  setCoachLayer(null)
  setRoster(DEMO_COACH, DEMO_ATHLETES)
})

describe('a coach who logs their own training', () => {
  const writes = (a: Account) => (['athlete', 'planner'] as const).map((w) => canWrite(w, a.uid, syncContext(a)))

  it('keeps and plans it beside the team, and takes no place on the plan', () => {
    const a = { ...coachWith('free', 2), trains: true }
    useViewer.setState({ role: 'athlete' })
    applyAccount(a)
    expect(ATHLETES.map((x) => x.name)).toEqual(['a0', 'a1', 'coach (you)'])
    expect(TEAM.map((x) => x.id)).toEqual(['a0', 'a1'])
    // A refresh leaves them on the side they are on.
    expect(useViewer.getState()).toMatchObject({ role: 'athlete', athleteId: 'coach', coached: false })
    expect(writes(a)).toEqual([true, true])
    expect(canWrite('athlete', 'a0', syncContext(a))).toBe(false)
    expect(coachRoom(a).used).toBe(2)
  })

  it('has none until they agree', () => {
    const a = coachWith('free', 1)
    applyAccount(a)
    expect(ATHLETES.map((x) => x.id)).toEqual(['a0'])
    expect(useViewer.getState().role).toBe('coach')
    expect(writes(a)).toEqual([false, false])
  })

  it('leaves the plan to their own coach, if they have one', () => {
    const a = { ...coachWith('free', 1), trains: true, coach: person('boss', 'coach', 'free') }
    expect(writes(a)).toEqual([true, false])
  })

  it('gets AI for themselves with the premium plan', () => {
    applyAccount({ ...coachWith('premium', 1), trains: true })
    expect(coachLayerOffReason('coach')).toBeNull()
    applyAccount({ ...coachWith('free', 1), trains: true })
    expect(coachLayerOffReason('coach')).toBe('AI is part of the premium plan.')
  })
})

describe('a coach’s room for athletes', () => {
  it('is FREE_COACH_ATHLETES on the free plan', () => {
    expect(coachRoom(coachWith('free', 2))).toEqual({ premium: false, used: 2, limit: FREE_COACH_ATHLETES })
  })

  it('has no limit on premium', () => {
    expect(coachRoom(coachWith('premium', 12))).toEqual({ premium: true, used: 12, limit: null })
  })
})

describe('AI through a coach', () => {
  it('needs a premium coach, even when the coach has switched it on', () => {
    applyAccount(coachWith('free', 1))
    expect(coachLayerOffReason('a0')).toBe('AI for your athletes comes with the premium plan.')
    applyAccount(coachWith('premium', 1))
    expect(coachLayerOffReason('a0')).toBeNull()
  })

  it('is off for an athlete whose coach is on the free plan', () => {
    applyAccount(athleteOf('free'))
    expect(coachLayerOffReason('a0')).toBe("Your coach's plan doesn't include AI.")
    applyAccount(athleteOf('premium'))
    expect(coachLayerOffReason('a0')).toBeNull()
  })
})
