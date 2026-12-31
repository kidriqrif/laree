/** Reads a session as a coach writes it in a notebook: "run 1.30", "easy 6km", "run 1.10, 15 x 1min". */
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
  /** The sets or pace written after a comma, in the coach's own words. */
  note?: string
}

const ONE_SPORT = 'One sport at a time. Add the next one after this.'
const HELP = 'Add a time or distance, such as 1.30 for 1 h 30 min, 45min or 6km.'
/** "1h30" and "1 h 30 min", rewritten as minutes. */
const HOURS_AND_MINUTES = /(?<![\w.:])(\d+)\s*h(?:rs?|ours?)?\s*(\d{1,2})(?:\s*m(?:in(?:ute)?s?)?)?\b(?!\s*k)/gi
const AMOUNT = /(?<![\w.:])(\d+(?:[.:]\d+)?)\s*(kilomet(?:re|er)s?|kms?|k|met(?:re|er)s?|m|hours|hour|hrs|hr|h|minutes|mins|min)?(?![\w.:])/gi

/** A pace, not a length: "5:00/km", "@ 5.30", "6min pace". */
const PACE = /@|\bpace\b|(?:\/|\bper\b)\s*(?:\d|k(?:m|ilo)?|m(?:i|ile)?\b)/i
const SETS = /\d\s*[x×]\s*\d/i
/** "400m 1.20" is a target for one rep. */
const REP = /(?<!\d)\d{2,3}\s*m\s+\d+[.:]\d\d/i
/** "5-6km" and "6,5km" are one quantity, not two. */
const RANGE = /\d+\s*[-\u2013+,&~]\s*\d+/

/** Words a session is described with. Beside one of these, or a sport, a number alone is hours. */
const SESSION_WORDS = new Set(
  'easy steady long hard slow fast tempo threshold speed hill hills interval intervals fartlek track trail recovery race brick'.split(' '),
)
const plain = (word: string | undefined): boolean =>
  word === undefined || /^\d/.test(word) || SESSION_WORDS.has(word.toLowerCase()) || Object.hasOwn(SPORT_WORDS, word.toLowerCase())

/**
 * The words around a number with no unit, when one of them says it may not be hours: "5 mph",
 * "8 strides", "zone 2". Any word not known here counts, so a new unit is asked about, never saved.
 */
function doubtful(text: string, start: number, end: number): string | null {
  const before = /([\p{L}\d.:]+)\s*$/u.exec(text.slice(0, start))?.[1]
  const after = /^\s*([\p{L}\d.:]+|%)/u.exec(text.slice(end))?.[1]
  const num = text.slice(start, end).trim()
  if (!plain(after)) return `${num} ${after}`
  return plain(before) ? null : `${before} ${num}`
}

/** One amount as seconds or metres, or null when it could mean two things. */
function amount(num: string, unit: string): { s: number } | { m: number } | null {
  const [whole = '', part] = num.split(/[.:]/)
  const n = Number(num.replace(':', '.'))
  if (unit.startsWith('k')) return { m: Math.round(n * 1000) }
  if (unit === 'm' || unit.startsWith('met')) return n >= 100 ? { m: n } : null
  if (unit.startsWith('min')) return part === undefined ? { s: n * 60 } : null
  // A coach's "1.30" is 1 h 30 min, and so is "1:30". "1.5" could be 1 h 5 min or an hour and a half.
  if (part?.length === 2) return Number(part) < 60 ? { s: Number(whole) * 3600 + Number(part) * 60 } : null
  if (part !== undefined) return unit === '' || num.includes(':') ? null : { s: Math.round(n * 3600) }
  // "run 2" is two hours. "run 45" is not 45 of them.
  return unit === '' && n > 9 ? null : { s: n * 3600 }
}

const sportsIn = (words: readonly string[]): Sport[] => [
  ...new Set(words.flatMap((w) => (Object.hasOwn(SPORT_WORDS, w) ? [SPORT_WORDS[w] as Sport] : []))),
]
const wordsIn = (text: string): string[] => text.toLowerCase().match(/\p{L}[\p{L}\d'-]*/gu) ?? []

export function parseShorthand(input: string): Shorthand | { error: string } {
  // A comma inside a number, as in "6,5km", does not start the note. "1.10,15 x 1min" does.
  const comma = /,\s+|(?<=\p{L}),|,(?=\d+\s*[x×]\s*\d|\d+[:.]\d\d|\d{2,3}\s*m\s)/iu.exec(input)
  const note = comma ? input.slice(comma.index + comma[0].length).trim() : ''
  if (comma && (SETS.test(note) || PACE.test(note) || REP.test(note))) {
    const session = parseShorthand(input.slice(0, comma.index))
    if ('error' in session) return session
    if (sportsIn(wordsIn(note)).some((s) => s !== session.sport)) return { error: ONE_SPORT }
    return { ...session, note }
  }
  if (SETS.test(input)) return { error: 'Write the total time first, then a comma and the sets, such as run 1.10, 15 x 1min.' }
  if (PACE.test(input)) return { error: 'Pace goes in after a comma, such as run 6km, 5:00/km.' }
  const range = RANGE.exec(input)
  if (range) return { error: `"${range[0]}" is not clear. ${HELP}` }
  const text = input.replace(HOURS_AND_MINUTES, (all, h: string, m: string) => (Number(m) < 60 ? `${Number(h) * 60 + Number(m)}min` : all))
  const out: Partial<Shorthand> = {}
  let bareTime = false
  for (const match of text.matchAll(AMOUNT)) {
    const [whole, num = '', unit = ''] = match
    const doubt = unit === '' ? doubtful(text, match.index, match.index + whole.length) : null
    if (doubt !== null) return { error: `"${doubt}" is not clear. ${HELP}` }
    const a = amount(num, unit.toLowerCase())
    if (!a) return { error: `"${whole.trim()}" is not clear. ${HELP}` }
    if ('s' in a ? out.durationS !== undefined : out.distanceM !== undefined) {
      return { error: 'Write one time and one distance for each session.' }
    }
    if ('s' in a) {
      out.durationS = a.s
      bareTime = unit === ''
    } else out.distanceM = a.m
  }
  // "400m 1.20" is 1 min 20 s for one rep, not 400 m in 1 h 20 min.
  if (bareTime && out.distanceM !== undefined && out.distanceM < 1000) {
    return { error: 'That looks like a target for one rep. Write the total time first, then a comma, such as run 1.10, 400m 1.20.' }
  }
  const rest = text.replace(AMOUNT, ' ')
  if (/(?<![\p{L}\d])\d/u.test(rest)) return { error: `Laree cannot read that. ${HELP}` }
  if (!((out.durationS ?? 0) > 0 || (out.distanceM ?? 0) > 0)) return { error: HELP }
  if ((out.durationS ?? 1) <= 0 || (out.durationS ?? 0) > 86_400 || (out.distanceM ?? 0) > 1_000_000) {
    return { error: 'That length does not fit one session.' }
  }

  const words = wordsIn(rest)
  const sports = sportsIn(words)
  if (sports.length > 1) return { error: ONE_SPORT }
  const title = [...words, ...(sports.length === 0 ? ['run'] : [])].join(' ')
  return { ...out, sport: sports[0] ?? 'run', title: title.charAt(0).toUpperCase() + title.slice(1) }
}
