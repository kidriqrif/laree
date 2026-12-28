// Training reminders (docs/dev/backend.md "Reminders"). Three callers, so the gateway checks no
// sign-in here (supabase/config.toml):
// - the app, signed in: {action: 'setup'} gives the key a browser needs, and whether email is set up;
// - the database's job, with its key: {action: 'run'} sends what is due, each person once a day;
// - a mail app's unsubscribe button: POST ?stop=<key>. Opened as a page it leads to the setting: link
//   scanners open addresses too, so that alone must not stop anything.
import { buildPushHTTPRequest } from 'npm:@pushforge/builder@2.0.5'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0'
import nodemailer from 'npm:nodemailer@11.4.1'
import { asCaller, asService, cors, reply } from '../_shared/http.ts'
import { publicKey, reminderText } from './message.ts'
import type { PlannedSession } from './message.ts'

interface Due {
  user_id: string
  push: boolean
  email: string | null
  stop_key: string
  sessions: PlannedSession[]
  check_in: boolean
}

const APP = Deno.env.get('APP_ORIGIN') ?? 'https://laree-pi.vercel.app'
const SMTP_USER = Deno.env.get('SMTP_USER') ?? ''
const SMTP_PASS = Deno.env.get('SMTP_PASS') ?? ''
const canEmail = Boolean(SMTP_USER && SMTP_PASS)
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
/** A reminder that could not be delivered by then is out of date. */
const PUSH_LIFE_S = 4 * 3600
/** What claim_reminders hands out at a time, and how long one run goes on asking. */
const BATCH = 50
const RUN_MS = 60_000

async function setup(req: Request): Promise<Response> {
  const { data: who } = await asCaller(req).auth.getUser()
  if (!who.user) return reply(401, { ok: false, reason: 'signed-out' })
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  // Kept only when there is no key yet: the answer is always the one in use.
  const { data: vapid, error } = await asService().rpc('push_keys', {
    p_url: Deno.env.get('SUPABASE_URL'),
    p_vapid: await crypto.subtle.exportKey('jwk', pair.privateKey),
  })
  if (error || !vapid) return reply(500, { ok: false, reason: 'keys' })
  return reply(200, { ok: true, key: publicKey(vapid as JsonWebKey), email: canEmail })
}

async function run(jobKey: string): Promise<Response> {
  if (!UUID.test(jobKey)) return reply(403, { ok: false, reason: 'key' })
  const db = asService()
  const end = Date.now() + RUN_MS
  for (;;) {
    const { data, error } = await db.rpc('claim_reminders', { p_key: jobKey, p_email: canEmail })
    if (error?.code === '42501') return reply(403, { ok: false, reason: 'key' })
    if (error) {
      console.error('claim_reminders failed', error.message)
      return reply(500, { ok: false, reason: 'claim' })
    }
    const due = data as Due[]
    if (due.length > 0) await sendAll(db, due)
    if (due.length < BATCH || Date.now() > end) return reply(200, { ok: true })
  }
}

async function sendAll(db: SupabaseClient, due: Due[]): Promise<void> {
  // Never the endpoint or the address: whoever has an endpoint can send to it.
  const failed = (what: string, why: unknown) =>
    console.error(what, why instanceof Error ? ((why as { code?: string }).code ?? why.name) : why)

  const { data: vapid } = await db.rpc('push_keys')
  const pushTo = due.filter((d) => d.push)
  const { data: devices, error: unread } = pushTo.length
    ? await db.from('push_subscriptions').select('endpoint, user_id, p256dh, auth').in('user_id', pushTo.map((d) => d.user_id))
    : { data: [], error: null }
  if (unread) failed('push subscriptions', unread.message)
  const pushes = (devices ?? []).map(async (s) => {
    const person = pushTo.find((d) => d.user_id === s.user_id)
    if (!person) return
    try {
      const { endpoint, headers, body } = await buildPushHTTPRequest({
        privateJWK: vapid as JsonWebKey,
        subscription: { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        message: { payload: { ...reminderText(person.sessions, person.check_in) }, adminContact: APP, options: { ttl: PUSH_LIFE_S } },
      })
      const res = await fetch(endpoint, { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(15_000) })
      await res.body?.cancel()
      // The browser dropped it: it will never work again.
      if (res.status === 404 || res.status === 410) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
      else if (!res.ok) failed('push refused', res.status)
    } catch (e) {
      failed('push', e)
    }
  })

  const mails = due.filter((d) => d.email)
  const mailer = nodemailer.createTransport({
    // Supabase lets functions reach port 465, not 25 or 587.
    host: Deno.env.get('SMTP_HOST') ?? 'smtp.gmail.com', port: 465, secure: true, pool: true, maxConnections: 3,
    auth: { user: SMTP_USER, pass: SMTP_PASS }, connectionTimeout: 20_000, socketTimeout: 30_000,
  })
  const emails = mails.map(async (d) => {
    const { title, body } = reminderText(d.sessions, d.check_in)
    const stop = `${Deno.env.get('SUPABASE_URL')}/functions/v1/reminders?stop=${d.stop_key}`
    try {
      await mailer.sendMail({
        from: { name: 'Laree', address: SMTP_USER },
        to: d.email ?? '',
        subject: title,
        text: `${body}\n\nOpen Laree: ${APP}/#/athlete/today\n\nYou asked for this reminder. Change or stop it under Reminders: ${APP}/#/athlete/me\n`,
        headers: { 'List-Unsubscribe': `<${stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      })
    } catch (e) {
      failed('email', e)
    }
  })
  await Promise.all([...pushes, ...emails])
  mailer.close()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const stop = new URL(req.url).searchParams.get('stop')
  if (req.method === 'GET' && stop !== null) return Response.redirect(`${APP}/#/athlete/me`, 303)
  if (req.method !== 'POST') return reply(405, { ok: false, reason: 'method' })
  if (stop !== null) {
    if (!UUID.test(stop)) return reply(400, { ok: false, reason: 'key' })
    // Set on an old project after a restore (docs/dev/runbook.md): the emails it sent still lead here.
    const moved = Deno.env.get('REMINDERS_MOVED_TO')
    if (moved) return fetch(`${moved}/functions/v1/reminders?stop=${stop}`, { method: 'POST' })
    const { error } = await asService().from('reminders').update({ email: false }).eq('stop_key', stop)
    return error ? reply(500, { ok: false, reason: 'stop' }) : reply(200, { ok: true })
  }
  const body = (await req.json().catch(() => null)) as { action?: unknown } | null
  if (body?.action === 'setup') return setup(req)
  if (body?.action === 'run') return run(req.headers.get('x-job-key') ?? '')
  return reply(400, { ok: false, reason: 'action' })
})
