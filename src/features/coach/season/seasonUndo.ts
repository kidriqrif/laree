import { useLaree } from '../../../data/store.ts'
import type { Phase, Race } from '../../../domain/types.ts'

type Slice = 'races' | 'phases'

/** The rows one action on the Season page changed. Only these: a sync may change others at any time. */
export interface SeasonChange {
  /** The rows it changed or removed, as they were. */
  before: { races: Race[]; phases: Phase[] }
  /** Ids of the rows it changed or added. */
  after: Record<Slice, string[]>
}

/** Run an action and say what it changed. Null when it changed nothing. */
export function changeMadeBy(action: () => void): SeasonChange | null {
  const was = useLaree.getState().data
  action()
  const is = useLaree.getState().data
  const without = <T>(rows: readonly T[], other: readonly T[]) => rows.filter((r) => !other.includes(r))
  const ids = (rows: readonly { id: string }[]) => rows.map((r) => r.id)
  const change: SeasonChange = {
    before: { races: without(was.races, is.races), phases: without(was.phases, is.phases) },
    after: { races: ids(without(is.races, was.races)), phases: ids(without(is.phases, was.phases)) },
  }
  const { before, after } = change
  return before.races.length + before.phases.length + after.races.length + after.phases.length > 0 ? change : null
}

/** Undo one change. False, with nothing done, when a row it left behind has been removed since. */
export function putBack({ before, after }: SeasonChange): boolean {
  const { data } = useLaree.getState()
  const present = (slice: Slice) => {
    const now = new Set(data[slice].map((r) => r.id))
    return after[slice].every((id) => now.has(id))
  }
  if (!present('races') || !present('phases')) return false
  const restore = <T extends { id: string }>(rows: readonly T[], old: readonly T[], changed: readonly string[]): T[] => {
    const gone = new Set([...changed, ...old.map((r) => r.id)])
    return [...rows.filter((r) => !gone.has(r.id)), ...old]
  }
  useLaree.setState((s) => ({
    data: {
      ...s.data,
      races: restore(s.data.races, before.races, after.races),
      phases: restore(s.data.phases, before.phases, after.phases),
    },
  }))
  return true
}
