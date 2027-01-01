import { expect, it } from 'vitest'
import type { PlannedWorkout, Sport } from '../../../domain/types.ts'
import { patternFor } from './fill.ts'

const week = (...sports: Sport[]) => sports.map((sport) => ({ athleteId: 'a', sport }) as PlannedWorkout)
const sports = (planned: PlannedWorkout[]) => new Set(patternFor(planned, 'a').flatMap((d) => d?.sport ?? []))

it('fills a runner’s season with runs, also when they swim and ride as cross-training', () => {
  expect(sports([])).toEqual(new Set(['run', 'strength']))
  expect(sports(week('run', 'run', 'run', 'bike', 'swim'))).toEqual(new Set(['run', 'strength']))
})

it('keeps a triathlete’s and a rider’s own weeks', () => {
  expect(sports(week('swim', 'swim', 'bike', 'bike', 'run', 'run'))).toEqual(new Set(['swim', 'bike', 'run']))
  expect(sports(week('bike', 'bike', 'run'))).toEqual(new Set(['bike', 'strength']))
})
