// AI text for Laree (docs/dev/backend.md "AI"). Rules decide what a summary says; a model only
// rewrites the wording. The request carries the rule-based draft, never raw health data, names or
// notes. Groq is the only provider, as the consent text says (src/ai/ConsentCopy.tsx).
import { asCaller, asService, cors, reply } from '../_shared/http.ts'
import { checkOutput } from './check.ts'

interface Draft {
  feature: 'recap' | 'checkin'
  athleteId: string
  headline: string
  lines: string[]
}

const DAILY_LIMIT = 40
const TIMEOUT_MS = 20_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Before changing the provider, read its terms: health data, and an app open to people from 13.
const PROVIDER = 'Groq'
const MODEL = 'openai/gpt-oss-120b'

function parseDraft(body: unknown): Draft | null {
  if (typeof body !== 'object' || body === null) return null
  const b = body as Record<string, unknown>
  const lines = b['lines']
  if (b['feature'] !== 'recap' && b['feature'] !== 'checkin') return null
  if (typeof b['athleteId'] !== 'string' || !UUID.test(b['athleteId'])) return null
  if (typeof b['headline'] !== 'string' || b['headline'].length > 200) return null
  if (!Array.isArray(lines) || lines.length > 6 || !lines.every((l) => typeof l === 'string' && l.length <= 400)) return null
  return { feature: b['feature'], athleteId: b['athleteId'], headline: b['headline'], lines: lines as string[] }
}

const SYSTEM = (feature: Draft['feature']) =>
  [
    'You rewrite short training summaries for an endurance-sport training app.',
    feature === 'recap'
      ? 'The reader is the athlete. Write to them as "you".'
      : 'The reader is the coach. Write about "the athlete".',
    'Keep every fact and every number exactly as given, written as digits with its unit and its sign. Add no new facts, numbers, dates, advice, diagnosis or medical claims.',
    'Keep the words that say what each number measures (such as resting, maximum, baseline, sleep, load, fitness, form, HRV), the sport, the day, the week (this, next, last) and any direction (up, down, missed, no) next to the same number. Do not add such words.',
    'Use only the words of the line you rewrite, plus small grammar words (the, a, you, your, was, is, in, on, and). Add no verbs, adjectives, adverbs, times, bounds (over, about) or advice of your own. Where a line has words between two numbers, keep that part exactly as it is. Return every sentence with no, not or never exactly as it is.',
    'Plain, warm British English. Short sentences.',
    'Return the same number of lines, in the same order. Each line rewrites the line at the same position and keeps all of that line\'s numbers, in the order given. If a line gives two values of the same kind, return that line unchanged.',
    'Reply with JSON only: {"headline": string of at most 90 characters, "lines": array of strings of at most 200 characters each}.',
  ].join(' ')

type Outcome =
  | { kind: 'ok'; headline: string; lines: string[]; tokensIn: number | null; tokensOut: number | null }
  | { kind: 'invalid'; tokensIn: number | null; tokensOut: number | null }
  | { kind: 'unavailable' }

async function ask(key: string, draft: Draft): Promise<Outcome> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      // A redirect could send the draft on to another address, in the clear too: refuse them all.
      redirect: 'error',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        // It cannot stop thinking, and thinking counts towards max_tokens.
        reasoning_effort: 'low',
        temperature: 0.2,
        // About 400 for the answer, the rest for thinking.
        max_tokens: 1500,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM(draft.feature) },
          { role: 'user', content: JSON.stringify({ headline: draft.headline, lines: draft.lines }) },
        ],
      }),
    })
    if (!res.ok) return { kind: 'unavailable' }
    const body = (await res.json()) as {
      choices?: { message?: { content?: string } }[]
      usage?: { prompt_tokens?: number; completion_tokens?: number }
    }
    const tokensIn = body.usage?.prompt_tokens ?? null
    const tokensOut = body.usage?.completion_tokens ?? null
    const checked = checkOutput(body.choices?.[0]?.message?.content ?? '', draft)
    return checked ? { kind: 'ok', ...checked, tokensIn, tokensOut } : { kind: 'invalid', tokensIn, tokensOut }
  } catch {
    return { kind: 'unavailable' }
  } finally {
    clearTimeout(timer)
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply(405, { ok: false, reason: 'method' })

  const caller = asCaller(req)
  const { data: who } = await caller.auth.getUser()
  if (!who.user) return reply(401, { ok: false, reason: 'signed-out' })

  const draft = parseDraft(await req.json().catch(() => null))
  if (!draft) return reply(400, { ok: false, reason: 'bad-request' })

  const { data: allowed, error } = await caller.rpc('ai_allowed', { athlete: draft.athleteId })
  if (error || allowed !== true) return reply(403, { ok: false, reason: 'not-allowed' })

  // Nothing to call: say so without using up a place.
  const key = Deno.env.get('GROQ_API_KEY')
  if (!key) return reply(503, { ok: false, reason: 'not-configured' })

  // Take a place in the daily allowance before the provider is called: two requests at once
  // cannot both take the last one, and a request counts even when it does not answer.
  const service = asService()
  const { data: runId, error: reserveError } = await service.rpc('reserve_ai_run', {
    p_user: who.user.id,
    p_athlete: draft.athleteId,
    p_feature: draft.feature,
    p_limit: DAILY_LIMIT,
  })
  if (reserveError) return reply(503, { ok: false, reason: 'unavailable' })
  if (runId === null) return reply(429, { ok: false, reason: 'daily-limit' })

  const out = await ask(key, draft)
  const { error: recordError } = await service
    .from('ai_runs')
    .update({
      provider: PROVIDER,
      model: MODEL,
      status: out.kind,
      input_tokens: out.kind === 'unavailable' ? null : out.tokensIn,
      output_tokens: out.kind === 'unavailable' ? null : out.tokensOut,
    })
    .eq('id', runId)
  if (recordError) console.error(`ai_runs ${runId} could not be updated: ${recordError.message}`)

  if (out.kind !== 'ok') return reply(502, { ok: false, reason: 'unavailable' })
  return reply(200, { ok: true, headline: out.headline, lines: out.lines, provider: PROVIDER, model: MODEL })
})
