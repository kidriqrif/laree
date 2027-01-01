/**
 * The signed-in account: who they are, who they coach or who coaches them, and what that means
 * for the roster, the viewer and the sync. Kept on the device too, so the app opens offline.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { create } from 'zustand'
import { setCoachLayer } from '../ai/consent.ts'
import { setRoster } from '../app/people.ts'
import type { Athlete, Person } from '../app/people.ts'
import { useViewer } from '../app/viewer.ts'
import { useLaree } from '../data/store.ts'
import type { Sport } from '../domain/types.ts'
import type { SyncContext } from './sync/docs.ts'

export interface Profile {
  id: string
  role: 'coach' | 'athlete'
  plan: 'free' | 'premium'
  display_name: string
  focus: string
  sports: string[]
  weight_kg: number | null
  baselines: { restingHr?: number; hrvMs?: number } | null
  onboarded_at: string | null
}

export interface Link {
  coach_id: string
  athlete_id: string
  ai_access: boolean
}

export interface Account {
  uid: string
  email: string
  profile: Profile
  /** A coach's athletes, or an athlete's own profile alone. */
  athletes: Profile[]
  /** Their own coach, when they have one. */
  coach: Profile | null
  /**
   * A coach who agreed that Laree keeps their health data, and so logs their own training too. Never
   * with a coach of their own: that coach writes their plan, and the coach pages would offer to change it.
   */
  trains?: boolean
  links: Link[]
}

export interface Invitation {
  id: string
  role: 'coach' | 'athlete'
  coach_name: string
  expires_at: string
}

type Status = 'loading' | 'signed-out' | 'ready' | 'error'

interface AccountState {
  status: Status
  account: Account | null
  invitations: Invitation[]
  error: string | null
  /** Something the person must be told on the next screen, e.g. after their account was deleted. */
  notice: string | null
  /** The introduction is open: after the first sign-up, or from Account. */
  intro: boolean
}

export const useAccount = create<AccountState>(() => ({ status: 'loading', account: null, invitations: [], error: null, notice: null, intro: false }))

/** The version of the consent wording. A new wording gets a new version and asks again. */
export const CONSENT_VERSION = '2026-11'

const CACHE_KEY = 'laree:live:account'
/** Where the auth client keeps its session (session.ts passes it as storageKey). */
export const AUTH_KEY = 'laree:auth'
const PROFILE_COLUMNS = 'id, role, plan, display_name, focus, sports, weight_kg, baselines, onboarded_at'

export async function loadAccount(client: SupabaseClient, uid: string, email: string): Promise<Account> {
  const { data: me, error } = await client.from('profiles').select(PROFILE_COLUMNS).eq('id', uid).single()
  if (error) throw new Error(error.message)
  const profile = me as Profile
  const { data: linkRows, error: linkError } = await client
    .from('coach_athletes')
    .select('coach_id, athlete_id, ai_access')
    .eq('status', 'active')
  if (linkError) throw new Error(linkError.message)
  const links = (linkRows ?? []) as Link[]
  const others = links.map((l) => (l.coach_id === uid ? l.athlete_id : l.coach_id))
  let people: Profile[] = []
  if (others.length > 0) {
    const { data, error: peopleError } = await client.from('profiles').select(PROFILE_COLUMNS).in('id', others)
    if (peopleError) throw new Error(peopleError.message)
    people = (data ?? []) as Profile[]
  }
  const coachId = links.find((l) => l.athlete_id === uid)?.coach_id
  const coach = people.find((p) => p.id === coachId) ?? null
  const byName = (a: Profile, b: Profile) => a.display_name.localeCompare(b.display_name)
  if (profile.role === 'coach') {
    const mine = new Set(links.filter((l) => l.coach_id === uid).map((l) => l.athlete_id))
    const { data: trains, error: consentError } = await client.rpc('has_consent', { person: uid, what: 'health_data' })
    if (consentError) throw new Error(consentError.message)
    return { uid, email, profile, athletes: people.filter((p) => mine.has(p.id)).toSorted(byName), coach, trains: trains === true && !coach, links }
  }
  return { uid, email, profile, athletes: [profile], coach, links }
}

export async function loadInvitations(client: SupabaseClient): Promise<Invitation[]> {
  const { data, error } = await client.rpc('my_invitations')
  if (error) throw new Error(error.message)
  return (data ?? []) as Invitation[]
}

const SPORTS: readonly Sport[] = ['swim', 'bike', 'run', 'strength', 'other']

function asAthlete(p: Profile): Athlete {
  const athlete: Athlete = {
    id: p.id,
    name: p.display_name || 'Athlete',
    blurb: p.focus,
    focus: p.focus,
    sports: p.sports.filter((s): s is Sport => (SPORTS as readonly string[]).includes(s)),
    baselines: { restingHr: p.baselines?.restingHr ?? 0, hrvMs: p.baselines?.hrvMs ?? 0 },
  }
  if (p.weight_kg !== null) athlete.weightKg = p.weight_kg
  return athlete
}

/** Do they keep training of their own? Every athlete does; a coach only once they have agreed. */
export const hasTraining = (a: Account): boolean => a.profile.role === 'athlete' || a.trains === true

export const isSelfCoached = (a: Account): boolean => hasTraining(a) && a.coach === null

/** How many athletes a coach on the free plan may have at once (the database says the same). */
export const FREE_COACH_ATHLETES = 3

/** Something that looks like an email address. Whether it exists, only the sent email can tell. */
export const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export interface CoachRoom {
  premium: boolean
  used: number
  /** Null on premium: no limit. */
  limit: number | null
}

/** A coach's room for athletes: a free coach has FREE_COACH_ATHLETES, a premium coach no limit. */
export function coachRoom(a: Account): CoachRoom {
  const premium = a.profile.plan === 'premium'
  return { premium, used: a.athletes.length, limit: premium ? null : FREE_COACH_ATHLETES }
}

export function syncContext(a: Account): SyncContext {
  return {
    uid: a.uid,
    role: a.profile.role,
    selfCoached: isSelfCoached(a),
    athleteIds: [...a.athletes.map((p) => p.id), ...(a.trains ? [a.uid] : [])],
  }
}

/** AI tiers (docs/dev/backend.md): the coach's grant for a coached athlete, the plan for a self-coached one. */
function applyAiTier(a: Account): void {
  const granted = (athleteId: string) => a.links.some((l) => l.athlete_id === athleteId && l.ai_access)
  if (a.profile.role === 'coach') {
    const premium = a.profile.plan === 'premium'
    // For their own training a coach with no coach goes by their plan, as any self-coached athlete does.
    const own = (athleteId: string) => athleteId === a.uid && isSelfCoached(a)
    setCoachLayer({
      on: (athleteId) => premium && (own(athleteId) || granted(athleteId)),
      offReason: (athleteId) =>
        own(athleteId) ? 'AI is part of the premium plan.' : premium ? 'Turn on AI access for them in Settings, under Team.' : 'AI for your athletes comes with the premium plan.',
    })
  } else if (isSelfCoached(a)) {
    const premium = a.profile.plan === 'premium'
    setCoachLayer({ on: () => premium, offReason: () => 'AI is part of the premium plan.' })
  } else {
    // A coached athlete's AI comes through their coach, and only a premium coach's (backend.md, "Tiers").
    const premiumCoach = a.coach?.plan === 'premium'
    setCoachLayer({
      on: (athleteId) => premiumCoach && granted(athleteId),
      offReason: () => (premiumCoach ? "Your coach hasn't turned on AI for you yet." : "Your coach's plan doesn't include AI."),
    })
  }
  // Selectors read the layer: wake them.
  useLaree.setState({})
}

/** Point the roster and the viewer at this account. */
export function applyAccount(a: Account): void {
  applyAiTier(a)
  const coachName = a.profile.role === 'coach' ? a.profile.display_name : (a.coach?.display_name ?? 'Coach')
  const coach: Person = { id: 'coach', name: coachName || 'Coach', blurb: '' }
  const roster = [...a.athletes.map(asAthlete), ...(a.trains ? [{ ...asAthlete(a.profile), self: true }] : [])]
  setRoster(coach, roster)
  const first = roster[0]?.id ?? a.uid
  const viewer = useViewer.getState()
  const coachAthleteId = roster.some((p) => p.id === viewer.coachAthleteId) ? viewer.coachAthleteId : first
  const plans = a.profile.role === 'coach' || isSelfCoached(a)
  useViewer.setState({
    rosterKey: roster.map((p) => p.id).join(),
    // Someone with both sides stays on the one they are on.
    role: !hasTraining(a) || (plans && viewer.role === 'coach') ? 'coach' : 'athlete',
    athleteId: hasTraining(a) ? a.uid : first,
    coachAthleteId,
    coached: a.coach !== null,
    chosen: true,
  })
}

/** The signed-in user id from the session the auth client saved, read without loading the client. */
export function savedSessionUid(): string | null {
  try {
    const raw = localStorage.getItem(AUTH_KEY)
    if (!raw) return null
    const saved = JSON.parse(raw) as { user?: { id?: unknown }; currentSession?: { user?: { id?: unknown } } }
    const id = saved.user?.id ?? saved.currentSession?.user?.id
    return typeof id === 'string' ? id : null
  } catch {
    return null
  }
}

/**
 * Open on the device's copy before any network: with a saved session and a cached account, the
 * app draws at once (also offline) and the auth client checks the session in the background.
 */
export function openFromCache(): void {
  const uid = savedSessionUid()
  const cached = uid ? readCachedAccount(uid) : null
  if (!cached) return
  applyAccount(cached)
  useAccount.setState({ status: 'ready', account: cached, error: null })
}

export function readCachedAccount(uid: string): Account | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    const a = raw ? (JSON.parse(raw) as Account) : null
    return a?.uid === uid ? a : null
  } catch {
    return null
  }
}

export function cacheAccount(a: Account | null): void {
  try {
    if (a) localStorage.setItem(CACHE_KEY, JSON.stringify(a))
    else localStorage.removeItem(CACHE_KEY)
  } catch {
    // Without storage the app still works online; it just cannot open offline.
  }
}
