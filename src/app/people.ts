/**
 * Who is on the team. The demo starts with the three seed athletes and the coach. The live app
 * replaces them with the signed-in account's roster through `setRoster`. The exports are `let`
 * bindings, so every importer reads the current roster: read them inside functions, never once at
 * module load.
 */
import { ATHLETES as SEED_ATHLETES } from '../data/seed/people.ts'
import type { Athlete as DomainAthlete, AthleteId } from '../domain/types.ts'

export type { AthleteId } from '../domain/types.ts'
export type ViewerChoice = 'coach' | AthleteId

export interface Person {
  id: ViewerChoice
  name: string
  /** One line for the role picker and menus. */
  blurb: string
}

/** An athlete as the screens show them: display copy plus the sports and baselines the metrics use. */
export interface Athlete extends Person, Omit<DomainAthlete, 'id' | 'name'> {
  id: AthleteId
  /** Sport focus, shown when no race is known. */
  focus: string
  /** Live: the coach's own entry, when they log their own training. */
  self?: boolean
}

const DEMO_COPY: Readonly<Record<string, { focus: string; blurb: string }>> = {
  amir: { focus: 'Half marathon', blurb: 'Half marathoner. Swims and rides as cross-training.' },
  danial: { focus: 'Marathon', blurb: 'Marathoner.' },
  irfan: { focus: 'Half marathon', blurb: 'Runner. On the bike while an injury heals.' },
}

export const DEMO_COACH: Person = {
  id: 'coach',
  name: 'Coach',
  blurb: 'Plan and review the team. Best on a laptop.',
}

export const DEMO_ATHLETES: readonly Athlete[] = SEED_ATHLETES.map((a) => ({
  ...a,
  focus: DEMO_COPY[a.id]?.focus ?? '',
  blurb: DEMO_COPY[a.id]?.blurb ?? '',
}))

// The live app starts with nobody: its roster comes from the signed-in account.
export let COACH: Person = DEMO_COACH
export let ATHLETES: readonly Athlete[] = __LIVE__ ? [] : DEMO_ATHLETES
/** The coach's athletes, without the coach. */
export let TEAM: readonly Athlete[] = ATHLETES
export let ATHLETE_IDS: readonly AthleteId[] = ATHLETES.map((a) => a.id)
/** Switcher order: Coach first, then the athletes. */
export let PEOPLE: readonly Person[] = [COACH, ...ATHLETES]

/** The roster under people's own names, and the coach's nicknames for them. */
let roster = ATHLETES
const NONE: Readonly<Record<string, string>> = {}
let nicknames = NONE
let groups = NONE

function nameRoster(): void {
  ATHLETES = roster
    .map((a) => (a.self ? { ...a, name: `${a.name} (you)` } : nicknames[a.id] ? { ...a, name: nicknames[a.id] as string } : a))
    // A group stands together in every list, by name, and whoever has none comes last.
    .sort((a, b) => {
      const [x, y] = [groups[a.id], groups[b.id]]
      return x && y ? x.localeCompare(y) : Number(!x) - Number(!y)
    })
  TEAM = ATHLETES.filter((a) => !a.self)
}

/** The coach's names and groups for their athletes, used in ATHLETES and TEAM. personName and PEOPLE keep the real ones. */
export function setCoachNames(nextNicknames = NONE, nextGroups = NONE): void {
  if (nextNicknames === nicknames && nextGroups === groups) return
  nicknames = nextNicknames
  groups = nextGroups
  nameRoster()
}

export const groupOf = (id: AthleteId): string | undefined => groups[id]

/** The coach's groups that have someone in them, in list order. */
export const groupNames = (): string[] => [...new Set(TEAM.flatMap((a) => groups[a.id] ?? []))]

/** A list cut into its groups, for a heading above each. With no groups at all it is one part without a name. */
export function inGroups<T extends { id: AthleteId }>(people: readonly T[]): { name: string | undefined; people: T[] }[] {
  const names = [...new Set(people.map((p) => groups[p.id]))]
  return names.map((name) => ({
    name: name ?? (names.length > 1 ? 'No group' : undefined),
    people: people.filter((p) => groups[p.id] === name),
  }))
}

/** Replace the roster. Call before the store's data for these people is set, so screens never miss a name. */
export function setRoster(coach: Person, athletes: readonly Athlete[]): void {
  COACH = coach
  roster = athletes
  nameRoster()
  ATHLETE_IDS = athletes.map((a) => a.id)
  PEOPLE = [coach, ...athletes]
}

export function isAthleteId(value: unknown): value is AthleteId {
  return typeof value === 'string' && ATHLETE_IDS.includes(value)
}

/** A person's own name, never a nickname: for anything the athlete can see. */
export function personName(choice: ViewerChoice): string {
  return PEOPLE.find((p) => p.id === choice)?.name ?? COACH.name
}

/** The colour of an athlete's tab in the coach's notebook. After six athletes the colours come round again. */
export function tabColour(id: AthleteId): string {
  return `var(--palette-tab-${(Math.max(0, ATHLETE_IDS.indexOf(id)) % 6) + 1})`
}
