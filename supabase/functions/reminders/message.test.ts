import { expect, it } from 'vitest'
import { publicKey, reminderText } from './message.ts'

it('names the sport and the length, and asks for a check-in only when there is none', () => {
  expect(reminderText([{ sport: 'run', seconds: 2400 }], true)).toEqual({
    title: 'Training today',
    body: 'Run, 40 min. Check in before you start.',
  })
  const three = [{ sport: 'swim', seconds: 3600 }, { sport: 'bike', seconds: 5400 }, { sport: 'other', seconds: null }]
  expect(reminderText(three, false).body).toBe('Swim, 1 h. Ride, 1 h 30 min. Session.')
})

it('gives the public key as an uncompressed point', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  expect(publicKey(await crypto.subtle.exportKey('jwk', pair.privateKey))).toBe(Buffer.from(raw).toString('base64url'))
})
