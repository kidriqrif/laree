/** Training reminders on this device (docs/dev/backend.md "Reminders"). The server decides when to send. */
import { deviceTimeZone } from './region.ts'
import { supabase } from './session.ts'

export interface Reminders {
  push: boolean
  email: boolean
  /** Local time, "07:00". */
  sendAt: string
}

export const NO_REMINDERS: Reminders = { push: false, email: false, sendAt: '07:00' }

/** On iPhone and iPad this is false until Laree is on the Home Screen. */
export const canPush = (): boolean => 'serviceWorker' in navigator && 'PushManager' in globalThis && 'Notification' in globalThis

export async function loadReminders(uid: string): Promise<(Reminders & { timeZone: string }) | null> {
  const { data, error } = await supabase().from('reminders').select('push, email, send_at, time_zone').eq('user_id', uid).maybeSingle()
  if (error) throw new Error(error.message)
  return data && { push: data.push, email: data.email, sendAt: String(data.send_at).slice(0, 5), timeZone: data.time_zone }
}

async function write(uid: string, r: Reminders): Promise<void> {
  const zone = deviceTimeZone()
  const { error } = await supabase()
    .from('reminders')
    .upsert({ user_id: uid, push: r.push, email: r.email, send_at: r.sendAt, ...(zone && zone.length <= 60 ? { time_zone: zone } : {}) })
  if (error) throw new Error(error.message)
}

/** This device's subscription, if it has one. Never waits for a service worker that is not there. */
export async function deviceSubscription(): Promise<PushSubscription | null> {
  if (!canPush()) return null
  return (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null
}

/** The server's key for push, and whether it can send email. */
async function setup(): Promise<{ key: string; email: boolean }> {
  const { data, error } = await supabase().functions.invoke('reminders', { body: { action: 'setup' } })
  if (error) throw new Error('Reminders could not be set up.')
  return data as { key: string; email: boolean }
}

const base64url = (b: ArrayBuffer | null): string =>
  btoa(String.fromCharCode(...new Uint8Array(b ?? new ArrayBuffer(0)))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

async function subscribe(key: string): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) throw new Error('No service worker')
  let sub = await reg.pushManager.getSubscription()
  // The server got a new key (a restored database): messages to the old subscription are refused.
  if (sub && base64url(sub.options.applicationServerKey) !== key) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  const { error } = await supabase().rpc('save_push_subscription', {
    endpoint: sub.endpoint,
    p256dh: base64url(sub.getKey('p256dh')),
    auth: base64url(sub.getKey('auth')),
  })
  if (error) throw new Error(error.message)
}

/** Stop notifications on this device. The server drops the address when it next finds it dead. */
export async function forgetDevice(): Promise<void> {
  await (await deviceSubscription())?.unsubscribe()
}

export const PUSH_UNSUPPORTED =
  'This browser cannot show notifications from Laree. On iPhone or iPad, add Laree to your Home Screen and open it from there.'
export const PUSH_BLOCKED = 'Notifications are blocked for Laree. Allow them in your browser or phone settings, then try again.'
export const EMAIL_OFF = 'Email reminders are not available yet. Choose a notification instead.'
const FAILED = 'Your reminders could not be saved. Check your connection and try again.'

/** One change at a time: a check started when the app opened must not undo a choice made meanwhile. */
let turn: Promise<unknown> = Promise.resolve()
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = turn.then(work)
  turn = mine.catch(() => undefined)
  return mine
}

/**
 * Save the choice. `here`: with push, also turn this device on. Returns an error message, or null.
 * Call it straight from a tap: browsers ask for permission only then.
 */
export async function saveReminders(uid: string, next: Reminders, here: boolean): Promise<string | null> {
  try {
    if (next.push && here) {
      if (!canPush()) return PUSH_UNSUPPORTED
      if ((await Notification.requestPermission()) !== 'granted') return PUSH_BLOCKED
    }
    return await inTurn(async () => {
      if ((next.push && here) || next.email) {
        const server = await setup()
        if (next.email && !server.email) return EMAIL_OFF
        if (next.push && here) await subscribe(server.key)
      }
      await write(uid, next)
      if (!next.push) await forgetDevice().catch(() => undefined)
      return null
    })
  } catch {
    return FAILED
  }
}

/** When the app opens: follow the device to a new time zone, and keep its subscription current. */
export function refreshReminders(uid: string): Promise<void> {
  return inTurn(async () => {
    const saved = await loadReminders(uid)
    const sub = await deviceSubscription()
    // Left by someone else who used this device, or push was turned off on another one.
    if (!saved?.push) await sub?.unsubscribe()
    if (!saved?.push && !saved?.email) return
    const zone = deviceTimeZone()
    if (zone && zone !== saved.timeZone) await write(uid, saved)
    if (saved.push && sub) await subscribe((await setup()).key)
  })
}
