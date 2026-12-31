import { describe, expect, it } from 'vitest'
import { parseShorthand } from './shorthand.ts'

describe('parseShorthand', () => {
  it.each([
    ['RUN 1', { sport: 'run', title: 'Run', durationS: 3600 }],
    ['SWIM 1.30', { sport: 'swim', title: 'Swim', durationS: 5400 }],
    ['bike 2:30', { sport: 'bike', title: 'Bike', durationS: 9000 }],
    ['run 1h30', { sport: 'run', title: 'Run', durationS: 5400 }],
    ['run 1 h 5 min', { sport: 'run', title: 'Run', durationS: 3900 }],
    ['run 1.5h', { sport: 'run', title: 'Run', durationS: 5400 }],
    ['core 30min', { sport: 'strength', title: 'Core', durationS: 1800 }],
    ['EASY 6KM', { sport: 'run', title: 'Easy run', distanceM: 6000 }],
    ['7KM / SPEED', { sport: 'run', title: 'Speed run', distanceM: 7000 }],
    ['easy z2 run 1h 10km', { sport: 'run', title: 'Easy z2 run', durationS: 3600, distanceM: 10000 }],
    ['swim 1500m', { sport: 'swim', title: 'Swim', distanceM: 1500 }],
  ])('reads %s', (text, expected) => {
    expect(parseShorthand(text)).toEqual(expected)
  })

  it.each([
    ['hill', /Add a time or distance/],
    ['run 0', /Add a time or distance/],
    ['run 45', /"45" is not clear/],
    ['run 1.5', /"1.5" is not clear/],
    ['run 1.75', /"1.75" is not clear/],
    ['run 30m', /"30m" is not clear/],
    ['run 30sec', /cannot read/],
    ['run z2', /Add a time or distance/],
    ['400m 1.20', /one rep/],
    ['15 x 1min', /total time first/],
    ['warm up 15min (6min pace)', /Pace goes in/],
    ['run 1 swim 1', /one time/],
    ['bike run 2', /One sport/],
    ['run 30h', /does not fit/],
  ])('asks again about %s', (text, message) => {
    const r = parseShorthand(text)
    expect('error' in r && r.error).toMatch(message)
  })
})
