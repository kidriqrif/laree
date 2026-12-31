/** Reads a session as a coach writes it in a notebook: "run 1.30", "easy 6km", "7km / speed". */
import type { Sport } from '../../../domain/types.ts'

const SPORT_WORDS: Record<string, Sport> = {
  run: 'run',
  jog: 'run',
  bike: 'bike',
  ride: 'bike',
  cycle: 'bike',
  swim: 'swim',
  strength: 'strength',
  gym: 'strength',
  weights: 'strength',
  core: 'strength',
}

export interface Shorthand {
  sport: Sport
  title: string
  durationS?: number
  distanceM?: number
}

const HELP = 'Add a time or distance, such as 1.30 for 1 h 30 min, 45min or 6km.'
/** "1h30" and "1 h 30 min", rewritten as the coach's own "1.30". */
const HOURS_AND_MINUTES = /(\d+)\s*h(?:rs?|ours?)?\s*(\d{1,2})(?:\s*m(?:in(?:ute)?s?)?)?\b(?!\s*k)/gi
const AMOUNT = /(?<![\w.:])(\d+(?:[.:]\d+)?)\s*(kilometres|km|k|metres|m|hours|hour|hrs|hr|h|minutes|mins|min)?(?![\w.:])/gi

/** One amount as seconds or metres, or null when it could mean two things. */
function amount(num: string, unit: string): { s: number } | { m: number } | null {
  const [whole = '', part] = num.split(/[.:]/)
  const n = Number(num.replace(':', '.'))
  if (unit.startsWith('k')) return { m: Math.round(n * 1000) }
  if (unit === 'm' || unit === 'metres') return n >= 100 ? { m: n } : null
  if (unit.startsWith('min')) return part === undefined ? { s: n * 60 } : null
  // A coach's "1.30" is 1 h 30 min, and so is "1:30". "1.5" could be 1 h 5 min or an hour and a half.
  if (part?.length === 2) return Number(part) < 60 ? { s: Number(whole) * 3600 + Number(part) * 60 } : null
  if (part !== undefined) return unit === '' || num.includes(':') ? null : { s: Math.round(n * 3600) }
  // "run 2" is two hours. "run 45" is not 45 of them.
  return unit === '' && n > 9 ? null : { s: n * 3600 }
}

export function parseShorthand(input: string): Shorthand | { error: string } {
  if (/\d\s*[x×]\s*\d/i.test(input)) {
    return { error: "Add the total time first, such as run 1.10. Then tap it and put the sets in Coach's note." }
  }
  const text = input.replace(HOURS_AND_MINUTES, (_, h: string, m: string) => `${h}.${m.padStart(2, '0')}`)
  const out: Partial<Shorthand> = {}
  let bareTime = false
  for (const [whole, num = '', unit = ''] of text.matchAll(AMOUNT)) {
    const a = amount(num, unit.toLowerCase())
    if (!a) return { error: `"${whole.trim()}" is not clear. ${HELP}` }
    if ('s' in a ? out.durationS !== undefined : out.distanceM !== undefined) {
      return { error: "Write one time and one distance. Pace goes in Coach's note." }
    }
    if ('s' in a) {
      out.durationS = a.s
      bareTime = unit === ''
    } else out.distanceM = a.m
  }
  // "400m 1.20" is 1 min 20 s for one rep, not 400 m in 1 h 20 min.
  if (bareTime && out.distanceM !== undefined && out.distanceM < 1000) {
    return { error: "That looks like a target for one rep. Add the session first, then put it in Coach's note." }
  }
  const rest = text.replace(AMOUNT, ' ')
  if (/(?<![\p{L}\d])\d/u.test(rest)) return { error: `Laree cannot read that. ${HELP}` }
  if (!((out.durationS ?? 0) > 0 || (out.distanceM ?? 0) > 0)) return { error: HELP }
  if ((out.durationS ?? 1) <= 0 || (out.durationS ?? 0) > 86_400 || (out.distanceM ?? 0) > 1_000_000) {
    return { error: 'That length does not fit one session.' }
  }

  const words = rest.toLowerCase().match(/\p{L}[\p{L}\d'-]*/gu) ?? []
  const sports = [...new Set(words.flatMap((w) => (Object.hasOwn(SPORT_WORDS, w) ? [SPORT_WORDS[w] as Sport] : [])))]
  if (sports.length > 1) return { error: 'One sport at a time. Add the next one after this.' }
  const title = [...words, ...(sports.length === 0 ? ['run'] : [])].join(' ')
  return { ...out, sport: sports[0] ?? 'run', title: title.charAt(0).toUpperCase() + title.slice(1) }
}
