import { sameValue } from '../../../data/sameValue.ts'
import { useLaree } from '../../../data/store.ts'
import type { Phase, Race } from '../../../domain/types.ts'

interface Rows {
  races: Race[]
  phases: Phase[]
}

/** The rows one action on the Season page changed. Only these: a sync may change others at any time. */
export interface SeasonChange {
  /** The rows it changed or removed, as they were. */
  before: Rows
  /** The rows it changed or added, as it left them. */
  after: Rows
}

/** Run an action and say what it changed. Null when it changed nothing. */
export function changeMadeBy(action: () => void): SeasonChange | null {
  const was = useLaree.getState().data
  action()
  const is = useLaree.getState().data
  const without = <T>(rows: readonly T[], other: readonly T[]) => rows.filter((r) => !other.includes(r))
  const change: SeasonChange = {
    before: { races: without(was.races, is.races), phases: without(was.phases, is.phases) },
    after: { races: without(is.races, was.races), phases: without(is.phases, was.phases) },
  }
  const { before, after } = change
  return before.races.length + before.phases.length + after.races.length + after.phases.length > 0 ? change : null
}

/** Undo one change. False, with nothing done, when a row it left behind has been changed or removed since. */
export function putBack({ before, after }: SeasonChange): boolean {
  const { data } = useLaree.getState()
  const untouched = <T extends { id: string }>(rows: readonly T[], left: readonly T[]) =>
    left.every((x) => sameValue(rows.find((r) => r.id === x.id), x))
  if (!untouched(data.races, after.races) || !untouched(data.phases, after.phases)) return false
  const restore = <T extends { id: string }>(rows: readonly T[], old: readonly T[], left: readonly T[]): T[] => {
    const gone = new Set([...left, ...old].map((r) => r.id))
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
