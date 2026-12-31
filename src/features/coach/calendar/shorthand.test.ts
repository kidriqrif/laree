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
    ['swim 400m 0h10', { sport: 'swim', title: 'Swim', durationS: 600, distanceM: 400 }],
    ['run 5 kms', { sport: 'run', title: 'Run', distanceM: 5000 }],
    ['2 easy run', { sport: 'run', title: 'Easy run', durationS: 7200 }],
    ['tempo 1.30', { sport: 'run', title: 'Tempo run', durationS: 5400 }],
    ['10km 1.30', { sport: 'run', title: 'Run', durationS: 5400, distanceM: 10000 }],
    ['1.30 / bricks', { sport: 'run', title: 'Bricks run', durationS: 5400 }],
    ['run 1.10, 15 x 1min', { sport: 'run', title: 'Run', durationS: 4200, note: '15 x 1min' }],
    ['run 1.10,15 x 1min', { sport: 'run', title: 'Run', durationS: 4200, note: '15 x 1min' }],
    ['run 1.10,5:00/km', { sport: 'run', title: 'Run', durationS: 4200, note: '5:00/km' }],
    ['run 1.10,400m 1.20', { sport: 'run', title: 'Run', durationS: 4200, note: '400m 1.20' }],
    ['easy 6km,5:00/km', { sport: 'run', title: 'Easy run', distanceM: 6000, note: '5:00/km' }],
    ['swim 1, 10 x 100m swim @ CSS, 20s rest', { sport: 'swim', title: 'Swim', durationS: 3600, note: '10 x 100m swim @ CSS, 20s rest' }],
    ['run 1.10, 400m 1.20', { sport: 'run', title: 'Run', durationS: 4200, note: '400m 1.20' }],
    ['run 1, hill', { sport: 'run', title: 'Run hill', durationS: 3600 }],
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
    ['run 1h75', /cannot read/],
    ['run 5 miles', /"5 miles" is not clear/],
    ['run 5 km 6 am', /"6 am" is not clear/],
    ['run zone 2', /"zone 2" is not clear/],
    ['run 8 strides', /"8 strides" is not clear/],
    ['gym 5 kg', /"5 kg" is not clear/],
    ['bike 5 mph', /"5 mph" is not clear/],
    ['bike 3 blorps', /"3 blorps" is not clear/],
    ['run block 2', /"block 2" is not clear/],
    ['run 5%', /"5 %" is not clear/],
    ['run 6,5km', /"6,5" is not clear/],
    ['run 10,5km', /"10,5" is not clear/],
    ['run 6,5km @ 5:00/km', /Pace goes in/],
    ['run 5-6km', /"5-6" is not clear/],
    ['run 6km @ 5:00/km', /Pace goes in/],
    ['run 6km 5min/km', /Pace goes in/],
    ['swim 1.30 per 100m', /Pace goes in/],
    ['run z2', /Add a time or distance/],
    ['400m 1.20', /one rep/],
    ['15 x 1min', /total time first/],
    ['warm up 15min (6min pace)', /Pace goes in/],
    ['run 1 swim 1', /one time/],
    ['run 40min, swim 30min', /one time/],
    ['run 40min, swim 10 x 100m', /One sport/],
    ['run, 15 x 1min', /Add a time or distance/],
    ['run 10km, 1h75', /cannot read/],
    ['bike run 2', /One sport/],
    ['run 30h', /does not fit/],
  ])('asks again about %s', (text, message) => {
    const r = parseShorthand(text)
    expect('error' in r && r.error).toMatch(message)
  })
})
